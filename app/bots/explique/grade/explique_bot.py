from langgraph.graph import END, StateGraph
from langgraph.graph.state import CompiledStateGraph

from app.bots.base import Bot
from app.bots.callbacks.base import ToolRoundCallbacks
from app.bots.callbacks.dedupe import dedupe_tool_results
from app.bots.explique.compilers.respond import ResponseCompiler
from app.bots.explique.compilers.transcribe_image import ImageTranscriptionCompiler
from app.bots.explique.explique_bot import ExpliqueBot
from app.bots.explique.grade.compilers.classify import GradeClassifyCompiler
from app.bots.explique.grade.compilers.detect_language import GradeLanguageDetectorCompiler
from app.bots.explique.grade.compilers.retrieve import GradeRetrieveCompiler
from app.bots.explique.grade.completion import topic_covered
from app.bots.explique.grade.models import GradeStudentIntent
from app.bots.explique.grade.node_names import GradeNode
from app.bots.explique.grade.nodes.decline_topic import decline_topic_node
from app.bots.explique.grade.nodes.derive_topic_points import derive_topic_points_node
from app.bots.explique.grade.nodes.evaluate import evaluate_node
from app.bots.explique.grade.nodes.finish import finish_node
from app.bots.explique.grade.nodes.invite import invite_node
from app.bots.explique.grade.nodes.lock_topic import lock_topic_node
from app.bots.explique.grade.nodes.no_answer import no_answer_node
from app.bots.explique.grade.nodes.plan_challenge import plan_challenge_node
from app.bots.explique.grade.nodes.present_menu import present_menu_node
from app.bots.explique.grade.nodes.redirect import redirect_node
from app.bots.explique.grade.nodes.respond import make_respond_node
from app.bots.explique.grade.nodes.transcribe_image import make_transcribe_image_node
from app.bots.explique.grade.state import GradeBotState
from app.bots.explique.grade.topics import Topics
from app.bots.explique.grade.transcript import is_pasted_tutor_reply
from app.bots.explique.grade.tutor_action import select_tutor_action
from app.bots.explique.models import MessageEvent, StudentIntent
from app.bots.explique.node_names import Node
from app.bots.explique.nodes.evaluate_response import make_evaluate_response_node
from app.bots.explique.nodes.select_action import make_select_action_node
from app.bots.nodes.classify import make_classify_node
from app.bots.nodes.detect_language import make_detect_language_node
from app.bots.nodes.model import make_model_node
from app.bots.nodes.tools import make_tools_node
from app.bots.nodes.transcribe_image import make_image_transcriber_node


class ExpliqueGradeBot(ExpliqueBot):
    """
    Abstract base for 'grade' bots: the exam-like flavour of explique.

    A session is graded on one curriculum topic the student picks before anything else
    happens; nothing else earns a reply, and covering that topic is what ends it. Up to
    the pick, no model runs but the language detector: the menu is the poller's list,
    the pick is string comparison, and the reply is a template.

    Subclasses must define: name, index, course_id, course_bot, groups.
    """

    # Course index (RAG).
    index: str

    # The Moodle course this bot's gates live in. Not optional: the menu comes from that
    # course's quizzes, so a bot without one has no exercise to run.
    course_id: int

    # The name of the course's own chatbot: the Open WebUI model the explique feedback revision links open.
    course_bot: str

    # The topics this course's quizzes are tagged with, republished by every polling pass.
    topics: Topics = Topics()

    # Whether to derive points from the topic name when the course material yields no points.
    allow_unsourced_points: bool = True

    # Every node that speaks to the student writes its own text to the stream,
    # canned messages included, so the student sees one pacing throughout.
    # Listing any of them here would send that node's message a second time.
    model_nodes = ()

    # The tutor's intents plus two an exam needs: a malicious turn that instructs the
    # bot instead of explaining, kept off the graded path so it is never scored, and a
    # turn that asks about the tutor's question itself, which has nothing to assess.
    INTENT_TOOL_CHOICES = ExpliqueBot.INTENT_TOOL_CHOICES | {
        GradeStudentIntent.JAILBREAK: {"tool_choice": None},
        GradeStudentIntent.CLARIFICATION: {"tool_choice": "auto"},
    }

    # --- Graph --------------------------------------

    @staticmethod
    def _direct_reply(state: GradeBotState) -> GradeNode | None:
        """The node that answers this turn from a template, or None for the graded exchange."""
        # A session that is over stays over, even once its topic has left the menu and no
        # lock resolves: nothing is classified, retrieved or evaluated, and the Moodle
        # write cannot fire twice.
        if state["session_finished"]:
            return GradeNode.FINISH
        topic_lock = state["topic_lock"]
        if topic_lock is None:
            return GradeNode.PRESENT_MENU
        if state.get("topic_unavailable"):
            return GradeNode.DECLINE_TOPIC
        if topic_lock.is_in_latest_turn(state["messages"]):
            return GradeNode.INVITE
        if is_pasted_tutor_reply(topic_lock.post_lock_turns(state["messages"])):
            return GradeNode.REDIRECT
        return None

    @classmethod
    def _route_after_derive_topic_points(cls, state: GradeBotState) -> Node:
        """A direct reply renders a template in the student's language, so it detects that first."""
        return Node.DETECT_LANGUAGE if cls._direct_reply(state) else Node.TRANSCRIBE_IMAGE

    @classmethod
    def _route_after_detect_language(cls, state: GradeBotState) -> GradeNode | str:
        return cls._direct_reply(state) or END

    @staticmethod
    def _route_after_transcribe_image(state: GradeBotState) -> Node | tuple[Node, ...]:
        """Retrieval runs alongside the classifier instead of after it (latency benefit in the hot path)."""
        if state.get("category") == MessageEvent.CONTENT_UNREADABLE:
            return Node.RESPOND
        return (Node.CLASSIFY, Node.DETECT_LANGUAGE, Node.RETRIEVE)

    @staticmethod
    async def _post_classify(_state: GradeBotState) -> None:
        """Junction where the classifier and the retrieval meet. Does no work itself."""
        return None

    @staticmethod
    def _route_after_classify(state: GradeBotState) -> Node | tuple[Node, ...] | GradeNode:
        """A graded session answers nothing but the topic it locked.
        A question about the tutor's own question is answered without grading, since it claims nothing.
        A request to move on claims nothing either, so only the planner reads it, to pick another point.
        Every other intent is redirected, and what was retrieved for it is unused."""
        if state["category"] == StudentIntent.IN_TOPIC_RESPONSE:
            return (Node.EVALUATE, Node.PLAN_CHALLENGE)
        if state["category"] == GradeStudentIntent.CLARIFICATION:
            return Node.RESPOND
        if state["category"] == StudentIntent.SKIP_TOPIC:
            return Node.PLAN_CHALLENGE
        return GradeNode.REDIRECT

    @staticmethod
    def _route_after_plan_challenge(state: GradeBotState) -> Node:
        """A request to move on was never evaluated, so its reply follows the plan alone."""
        return Node.RESPOND if state["category"] == StudentIntent.SKIP_TOPIC else Node.SELECT_ACTION

    def _route_after_select_action(self, state: GradeBotState) -> Node | GradeNode:
        """A covered topic ends the exercise instead of extending it; a turn that could not be evaluated gets
        NO_ANSWER."""
        if state["student_state"] is None:
            return GradeNode.NO_ANSWER
        is_topic_covered = topic_covered(
            plan=state.get("challenge_plan"),
            student_state=state["student_state"],
            explaining_turns=state["topic_lock"].explaining_turns(self.prompt_search_path, state["messages"]),
        )
        return GradeNode.FINISH if is_topic_covered else Node.RESPOND

    def build_graph(self) -> CompiledStateGraph:
        """Compile the graded flow:

        lock_topic ─► derive_topic_points ─┬─ (a direct reply) ─► detect_language ─┬─ (no topic yet) ────────► present_menu ─► END
                                           │                                      ├─ (topic unavailable) ───► decline_topic ─► END
                                           │                                      ├─ (picked in this turn) ─► invite ───────► END
                                           │                                      ├─ (a reply pasted back) ─► redirect ─────► END
                                           │                                      └─ (already finished) ────► finish ───────► END
                                           └─ (picked earlier) ─► transcribe_image ─► … ─► evaluate_response ─► END

        `lock_topic` is the entry point, so nothing is fetched or transcribed before a topic is
        picked. `derive_topic_points` runs before the branches so every turn past the lock reads a
        warm cache; the standard is keyed on the topic's material and shared across students. A topic
        with no points to grade against is unavailable.

        From `transcribe_image` on, the graded exchange is the tutor's without its exits:

        transcribe_image ─┬─ (content unreadable) ─────────────────────────────────────► respond
                          ├─ detect_language (writes `lang_code`, then ends)
                          ├─ classify ─────────────────────────────────────────────────────┐
                          └─ retrieve ─┬─ (tool call) ────► tools ──────┐                  │
                                       └─ (no tool call) ───────────────┴─► post_retrieve ─┴─► post_classify ─┐
                                                                                                              │
            ┌─────────────────────────────────────────────────────────────────────────────────────────────────┘
            ├─ (anything but an explanation) ─► redirect ─► END
            ├─ (a question about the tutor's question) ─► respond
            ├─ (a request to move on) ─► plan_challenge ─► respond
            └─ (an explanation) ─┬─ evaluate ───────┬─► select_action ─┬─ (covered) ─► finish ─► END
                                 └─ plan_challenge ─┘                  ├─ (not evaluated) ─► no_answer ─► END
                                                                       └─ (points left) ─► respond

            respond ─────────► evaluate_response ──(accepted, or budget spent)──► END
               ▲                       │
               └───────(rejected)──────┘

        `post_classify` waits for both `classify` and `post_retrieve`. `respond` streams through a
        `StreamGate` and writes `candidate_response`, not `messages`;
        `evaluate_response` creates the message and streams what the gate held back. `finish` is
        the only way out: it runs the recap alongside the Moodle write, and covering the topic is
        what earns it. `no_answer` sends the canned apology when `evaluate` failed, since there
        is no verdict to answer from.
        """
        tools = self.build_tools()

        workflow = StateGraph(GradeBotState, context_schema=Bot)
        workflow.add_node(GradeNode.LOCK_TOPIC, lock_topic_node)
        workflow.add_node(GradeNode.DERIVE_TOPIC_POINTS, derive_topic_points_node)
        workflow.add_node(GradeNode.PRESENT_MENU, present_menu_node)
        workflow.add_node(GradeNode.INVITE, invite_node)
        workflow.add_node(GradeNode.DECLINE_TOPIC, decline_topic_node)
        workflow.add_node(GradeNode.REDIRECT, redirect_node)
        workflow.add_node(GradeNode.FINISH, finish_node)
        workflow.add_node(
            Node.TRANSCRIBE_IMAGE,
            make_transcribe_image_node(
                make_image_transcriber_node(
                    ImageTranscriptionCompiler,
                    on_unreadable=MessageEvent.CONTENT_UNREADABLE,
                )
            ),
        )
        workflow.add_node(
            Node.DETECT_LANGUAGE,
            make_detect_language_node(GradeLanguageDetectorCompiler),
        )
        # The tutor's nodes are typed on the state the tutor writes, and a node receives
        # only the keys its type names; these read the graded conversation, which
        # takes the lock, so the graded state is declared for them.
        workflow.add_node(
            Node.CLASSIFY,
            make_classify_node(
                self.INTENT_TOOL_CHOICES,
                fallback=StudentIntent.IN_TOPIC_RESPONSE,
                compiler=GradeClassifyCompiler,
                max_retries=1,
            ),
            input_schema=GradeBotState,
        )
        retrieve_node = make_model_node(
            tools,
            name=Node.RETRIEVE,
            compiler=GradeRetrieveCompiler,
            on_text=Node.POST_RETRIEVE,
            on_tools=Node.TOOLS,
            max_tool_rounds=self.MAX_RETRIEVAL_ROUNDS,
            text_is_reply=False,
        )
        workflow.add_node(retrieve_node.name, retrieve_node, input_schema=GradeBotState)

        workflow.add_node(
            Node.TOOLS, make_tools_node(tools, tool_round_callbacks=ToolRoundCallbacks(after=(dedupe_tool_results,)))
        )
        workflow.add_node(Node.POST_RETRIEVE, self._post_retrieve)
        workflow.add_node(GradeNode.POST_CLASSIFY, self._post_classify)
        workflow.add_node(Node.EVALUATE, evaluate_node)
        workflow.add_node(GradeNode.NO_ANSWER, no_answer_node)
        workflow.add_node(Node.PLAN_CHALLENGE, plan_challenge_node)
        workflow.add_node(Node.SELECT_ACTION, make_select_action_node(select_tutor_action))
        workflow.add_node(Node.RESPOND, make_respond_node(on_candidate_response=Node.EVALUATE_RESPONSE))
        workflow.add_node(
            Node.EVALUATE_RESPONSE, make_evaluate_response_node(on_retry=Node.RESPOND, compiler=ResponseCompiler)
        )

        workflow.set_entry_point(GradeNode.LOCK_TOPIC)
        workflow.add_edge(GradeNode.LOCK_TOPIC, GradeNode.DERIVE_TOPIC_POINTS)
        workflow.add_conditional_edges(GradeNode.DERIVE_TOPIC_POINTS, self._route_after_derive_topic_points)
        workflow.add_edge(GradeNode.PRESENT_MENU, END)
        workflow.add_edge(GradeNode.INVITE, END)
        workflow.add_edge(GradeNode.DECLINE_TOPIC, END)
        workflow.add_edge(GradeNode.REDIRECT, END)
        workflow.add_edge(GradeNode.FINISH, END)
        workflow.add_edge(GradeNode.NO_ANSWER, END)
        workflow.add_conditional_edges(Node.DETECT_LANGUAGE, self._route_after_detect_language)
        workflow.add_conditional_edges(Node.TRANSCRIBE_IMAGE, self._route_after_transcribe_image)
        workflow.add_edge([Node.CLASSIFY, Node.POST_RETRIEVE], GradeNode.POST_CLASSIFY)
        workflow.add_conditional_edges(GradeNode.POST_CLASSIFY, self._route_after_classify)
        workflow.add_edge(Node.EVALUATE, Node.SELECT_ACTION)
        workflow.add_conditional_edges(Node.PLAN_CHALLENGE, self._route_after_plan_challenge)
        workflow.add_conditional_edges(Node.SELECT_ACTION, self._route_after_select_action)

        return workflow.compile()
