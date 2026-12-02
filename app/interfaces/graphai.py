import asyncio
import logging
import time
from datetime import datetime

import httpx
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator, model_validator

from app.config import config
from app.logging_config import truncate

logger = logging.getLogger(__name__)

# Scalars as the endpoint sometimes sends them: booleans and nulls serialized
# as their string forms by at least one index (e.g. the case-studies one).
STRING_SCALARS = {"None": None, "True": True, "False": False}

# How the index writes when a video chunk starts: minutes, seconds and their fraction, or an SRT time.
VIDEO_START_TIME_FORMATS = ("%M:%S,%f", "%M:%S:%f", "%H:%M:%S,%f")


def _parse_video_start_time(start_time: str) -> int | None:
    """The second a start time names; None when it is in none of `VIDEO_START_TIME_FORMATS`."""
    for time_format in VIDEO_START_TIME_FORMATS:
        try:
            start = datetime.strptime(start_time, time_format)
        except ValueError:
            continue
        return start.hour * 3600 + start.minute * 60 + start.second
    logger.warning("Unreadable video start time %r; the video plays from its start", start_time)
    return None


class RAGChunk(BaseModel):
    """One chunk as the RAG index returns it."""

    model_config = ConfigDict(frozen=True, extra="ignore", populate_by_name=True)

    type: str | None = None
    subtype: str | None = None
    title: str | None = None
    original_link: str | None = None
    page: list[int] | None = None
    position: str | None = None
    content: str | None = None
    content_en: str | None = Field(default=None, alias="content.en")
    content_fr: str | None = Field(default=None, alias="content.fr")
    week: int | None = None
    # LNCM format ('L1C2') on some indexes, a plain integer on others.
    number: int | str | None = None
    associated_video_lectures: list["RAGChunk"] | None = None
    # Where a video chunk's excerpt starts in its video, so its link can open there; in one of `VIDEO_START_TIME_FORMATS`.
    video_start_time: str | None = Field(default=None, alias="start_time")

    @model_validator(mode="before")
    @classmethod
    def _coerce_string_scalars(cls, raw: object) -> object:
        if isinstance(raw, dict):
            return {
                key: STRING_SCALARS.get(value, value) if isinstance(value, str) else value for key, value in raw.items()
            }
        return raw

    @property
    def chunk_type(self) -> str | None:
        """`type: subtype` — never the literal string "None" when either is missing."""
        if self.type is None:
            return None
        return f"{self.type}: {self.subtype}" if self.subtype is not None else self.type

    @property
    def link(self) -> str | None:
        """`original_link`, opening at the second a video chunk starts when the index gives it."""
        start = _parse_video_start_time(self.video_start_time) if self.original_link and self.video_start_time else None
        return self.original_link if start is None else f"{self.original_link}#t={start}"

    def to_dict(self) -> dict:
        return self.model_dump(exclude_none=True, by_alias=True)


class RAGResult(BaseModel):
    """The RAG endpoint's response: a batch of chunks, each validated on its
    own so one malformed chunk is dropped and logged rather than failing the
    whole retrieval."""

    model_config = ConfigDict(frozen=True)

    chunks: list[RAGChunk]

    @field_validator("chunks", mode="before")
    @classmethod
    def validate_chunks(cls, raw: list[dict]) -> list[RAGChunk]:
        chunks = []
        for item in raw:
            try:
                chunks.append(RAGChunk.model_validate(item))
            except ValidationError as error:
                logger.warning("Dropping RAG result that failed validation: %s", truncate(error))
        return chunks

    def to_dict(self) -> dict:
        return self.model_dump(exclude_none=True, by_alias=True)

    def __add__(self, other: "RAGResult") -> "RAGResult":
        return RAGResult(chunks=self.chunks + other.chunks)


EMPTY_RAG_RESULT = RAGResult(chunks=[])


class GraphAIClient:
    def __init__(self):
        self.url = f"{config.graphai.host}:{config.graphai.port}"
        self.username = config.graphai.username
        self.password = config.graphai.password

        self.bearer_token = None
        self._http_client: httpx.AsyncClient | None = None

    @property
    def http_client(self) -> httpx.AsyncClient:
        """The connection pool, created on first use and again after `aclose`."""
        if self._http_client is None:
            self._http_client = httpx.AsyncClient(base_url=self.url)

        return self._http_client

    async def aclose(self) -> None:
        """Close the pool. Called once, on shutdown."""
        if self._http_client is not None:
            await self._http_client.aclose()
            self._http_client = None

    async def authenticate(self):
        headers = {
            "accept": "application/json",
            "Content-Type": "application/x-www-form-urlencoded",
        }
        data = {
            "grant_type": "password",
            "username": self.username,
            "password": self.password,
            "scope": "",
            "client_id": "",
            "client_secret": "",
        }

        try:
            resp = await self.http_client.post("/token", headers=headers, data=data)
            result = resp.json()

            self.bearer_token = result.get("access_token")
            if not self.bearer_token:
                logger.error("Unexpected authentication response: %s", truncate(result))

        except httpx.TimeoutException:
            logger.warning("Request to authenticate timed out, subsequent requests will more likely fail.")

    async def call_async_endpoint(self, endpoint, payload, timeout=10, verbose=False):
        # Make sure we are authenticated
        await self.authenticate()

        headers = {"Authorization": f"Bearer {self.bearer_token}"}

        async with httpx.AsyncClient(timeout=timeout) as client:
            # Make first request, which will return a task_id
            resp = await client.post(f"{self.url}{endpoint}", headers=headers, json=payload)
            response = resp.json()

            if verbose:
                logger.debug(response)

            task_id = response["task_id"]

            # Poll for result until timeout is reached
            limit_time = time.time() + timeout

            while True:
                resp = await client.get(f"{self.url}{endpoint}/status/{task_id}", headers=headers)
                response = resp.json()

                if verbose:
                    logger.debug(response)

                # If result is available, return it
                if response.get("task_result") is not None:
                    return response["task_result"]

                # If status is FAILURE, return immediately
                if response.get("task_status") == "FAILURE":
                    logger.error("Task failed: %s", truncate(response))
                    return None

                # Stop if timeout is reached
                if time.time() > limit_time:
                    logger.warning("Timeout reached for payload %s", truncate(payload))
                    break

                # Wait before next iteration
                await asyncio.sleep(1)

        return None

    async def call_sync_endpoint(self, endpoint, payload, timeout=30, verbose=False):
        try:
            if self.bearer_token is None:
                await self.authenticate()

            resp = await self._post(endpoint, payload, timeout)
            if resp.status_code == httpx.codes.UNAUTHORIZED:
                await self.authenticate()
                resp = await self._post(endpoint, payload, timeout)

            response = resp.json()

            if verbose:
                logger.debug(response)

            return response
        except httpx.TimeoutException:
            logger.warning("Request to %s timed out after %s seconds, returning None", endpoint, timeout)
            return None

    async def _post(self, endpoint: str, payload: dict, timeout: float) -> httpx.Response:
        headers = {"Authorization": f"Bearer {self.bearer_token}"}
        return await self.http_client.post(endpoint, headers=headers, json=payload, timeout=timeout)

    async def rag_retrieve(
        self, index: str, texts: list[str], limit: int = 10, filters: BaseModel | None = None
    ) -> RAGResult:
        # Clean texts
        texts = [text.strip() for text in texts if text.strip()]

        # Join texts into one string
        texts = "    ".join(texts)

        # Prepare payload
        payload = {
            "index": index,
            "text": texts,
            "limit": limit,
        }

        filters_dict = filters.model_dump(exclude_none=True) if isinstance(filters, BaseModel) else (filters or {})
        if filters_dict:
            payload["filters"] = filters_dict

        # Send request and return empty if it fails
        try:
            response = await self.call_sync_endpoint(endpoint="/rag/retrieve", payload=payload)
        except Exception as error:
            logger.exception("Error retrieving document chunks: %s", error)
            return EMPTY_RAG_RESULT

        # Return empty if there is no response (a timed-out request answers None)
        # or it is not marked as successful
        if not response or not response.get("successful"):
            logger.error("Unsuccessful retrieval of chunks: %s", truncate(response and response.get("result", [])))
            return EMPTY_RAG_RESULT

        return RAGResult(chunks=response.get("result", []))


# Shared singleton — logs in once, and again whenever its token is rejected
graphai = GraphAIClient()
