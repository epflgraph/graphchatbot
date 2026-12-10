import logging
from typing import Optional

from pydantic import ValidationInfo

logger = logging.getLogger(__name__)


def digits_or_none(value: object, info: ValidationInfo, length: int | None = None) -> Optional[str]:
    """Keep `value` if it is all digits (exactly `length` of them, if given); otherwise return `None` and log it."""
    if isinstance(value, int) and not isinstance(value, bool):
        value = str(value)
    if isinstance(value, str) and value.isascii() and value.isdigit() and (length is None or len(value) == length):
        return value
    # Dropping keeps the rest of the input usable; rejecting would fail all of it.
    if value is not None:
        logger.warning("Dropped the %s %r, which is not %s digits", info.field_name, value, length or "all")
    return None
