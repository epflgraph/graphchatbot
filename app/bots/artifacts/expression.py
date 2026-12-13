import ast
import keyword
import math
import operator
from collections.abc import Mapping
from dataclasses import dataclass
from functools import partial, reduce
from typing import Annotated, Self

from pydantic import PlainSerializer, PlainValidator

# The value of each name a formula leaves open.
Values = Mapping[str, float]

# A formula's tree as JSON: a number, a variable's name, or an operation's name followed by its operands.
# A sum is the one exception: ["sum", index name, start, stop, term].
type Tree = float | str | list[Tree]


def _factorial(num: float, max: int) -> float:
    """The factorial of a whole `num` from 0 to `max`, multiplied up as `scripts/expression.js` does."""
    if num < 0 or num != math.floor(num):
        raise ValueError(f"{num}! is not defined")
    if num > max:
        raise OverflowError(f"{num}! is past what a float holds")
    return math.prod(range(2, int(num) + 1), start=1.0)


def _floor_division(num: float, divisor: float) -> float:
    """`num // divisor` as the floor of the quotient, as `scripts/expression.js` computes it, never Python's `//`."""
    return float(math.floor(num / divisor))


def _sign(num: float) -> float:
    """-1, 0 or 1 as `num` is negative, zero or positive, keeping a zero's sign and NaN, as `Math.sign` does."""
    return num if num == 0 or math.isnan(num) else math.copysign(1.0, num)


@dataclass(frozen=True)
class Number:
    """A number written in the formula, or a constant it names."""

    value: float

    def at(self, values: Values) -> float:
        return self.value

    @property
    def variables(self) -> frozenset[str]:
        return frozenset()

    def tree(self) -> Tree:
        return self.value


@dataclass(frozen=True)
class Variable:
    """A name the formula leaves open: `x`, or a parameter the student moves."""

    name: str

    def at(self, values: Values) -> float:
        return values[self.name]

    @property
    def variables(self) -> frozenset[str]:
        return frozenset({self.name})

    def tree(self) -> Tree:
        return self.name


@dataclass(frozen=True)
class Operation:
    """One of `OPERATIONS`, applied to its operands."""

    name: str
    operands: tuple["Node", ...]

    def at(self, values: Values) -> float:
        return OPERATIONS[self.name](*(operand.at(values) for operand in self.operands))

    @property
    def variables(self) -> frozenset[str]:
        return frozenset().union(*(operand.variables for operand in self.operands))

    def tree(self) -> Tree:
        return [self.name, *(operand.tree() for operand in self.operands)]


@dataclass(frozen=True)
class Sum:
    """`term` added up for each whole `index` from `start` up to, not including, `stop`."""

    # Most terms one sum adds; past it the sum has no value, so no slider can stall the page.
    # SHORTCUT: a heavy term still makes each redraw slow; upgrade: cap the term's node count too.
    MAX_TERMS = 60
    # The largest whole number JS counts exactly, `Number.MAX_SAFE_INTEGER`; past it the page's loop never ends.
    MAX_BOUND = 2**53 - 1

    index: str
    start: "Node"
    stop: "Node"
    term: "Node"

    def at(self, values: Values) -> float:
        # Rounded half up, as `scripts/expression.js` rounds them.
        start, stop = (math.floor(bound.at(values) + 0.5) for bound in (self.start, self.stop))
        if max(abs(start), abs(stop)) > self.MAX_BOUND or stop - start > self.MAX_TERMS:
            raise ValueError(f"A sum from {start} to {stop} is past what the page can add up")
        # Added up left to right, as `scripts/expression.js` adds them; `sum()` would compensate for rounding.
        terms = (self.term.at({**values, self.index: current}) for current in range(start, stop))
        return reduce(operator.add, terms, 0.0)

    @property
    def variables(self) -> frozenset[str]:
        return (self.term.variables - {self.index}) | self.start.variables | self.stop.variables

    def tree(self) -> Tree:
        return ["sum", self.index, self.start.tree(), self.stop.tree(), self.term.tree()]


Node = Number | Variable | Operation | Sum


@dataclass(frozen=True)
class Expression:
    """A formula, read once into a tree of whitelisted operations."""

    # Longest formula read.
    MAX_LENGTH = 200
    # The characters a formula is written in; binds decoding only, so LaTeX, `^` and quotes can't be written.
    PATTERN = r"^[a-z0-9_ +\-*/().,]+$"
    # Constants a formula may name.
    CONSTANTS = {"pi": math.pi, "e": math.e}
    # The largest n whose n! a float holds.
    MAX_FACTORIAL = 170
    # Functions a formula may call, each with its one argument.
    FUNCTIONS = {
        "sin": math.sin,
        "cos": math.cos,
        "tan": math.tan,
        "asin": math.asin,
        "acos": math.acos,
        "atan": math.atan,
        "sinh": math.sinh,
        "cosh": math.cosh,
        "tanh": math.tanh,
        "exp": math.exp,
        "log": math.log,
        "sqrt": math.sqrt,
        "abs": abs,
        "sign": _sign,
        "factorial": partial(_factorial, max=MAX_FACTORIAL),
    }
    # The names a partial sum is written with.
    SUM_NAMES = frozenset({"sum", "range"})
    # Names a formula already gives a meaning to, and Python's keywords, which it can't read as names.
    RESERVED_NAMES = frozenset(CONSTANTS) | frozenset(FUNCTIONS) | SUM_NAMES | frozenset(keyword.kwlist)
    # The operation each arithmetic operator stands for.
    BINARY_OPERATIONS = {
        ast.Add: "add",
        ast.Sub: "sub",
        ast.Mult: "mul",
        ast.Div: "div",
        ast.FloorDiv: "floordiv",
        ast.Pow: "pow",
    }

    root: Node

    @classmethod
    def parse(cls, source: object) -> Self:
        """The formula `source` spells; ValueError for anything but whitelisted arithmetic."""
        if not isinstance(source, str) or len(source) > cls.MAX_LENGTH:
            raise ValueError(f"A formula must be text of at most {cls.MAX_LENGTH} characters")
        try:
            body = ast.parse(source, mode="eval").body
        except (SyntaxError, RecursionError, MemoryError) as error:
            raise ValueError(f"{source!r} is not a valid formula") from error
        if sum(isinstance(node, ast.GeneratorExp) for node in ast.walk(body)) > 1:
            raise ValueError(f"{source!r} holds more than one generator expression")
        return cls(cls._read(body))

    @classmethod
    def _read(cls, node: ast.expr) -> Node:
        """The tree `node` stands for, if it is whitelisted arithmetic."""
        match node:
            case ast.Constant(value=bool()):
                raise ValueError(f"{ast.unparse(node)!r} is not a number")
            case ast.Constant(value=int() | float() as value) if math.isfinite(value):
                return Number(float(value))
            case ast.Name(id=name) if name in cls.CONSTANTS:
                return Number(cls.CONSTANTS[name])
            case ast.Name(id=name):
                return Variable(name)
            case ast.UnaryOp(op=ast.UAdd(), operand=operand):
                return cls._read(operand)
            case ast.UnaryOp(op=ast.USub(), operand=operand):
                return Operation("neg", (cls._read(operand),))
            case ast.BinOp(left=left, op=op, right=right) if type(op) in cls.BINARY_OPERATIONS:
                return Operation(cls.BINARY_OPERATIONS[type(op)], (cls._read(left), cls._read(right)))
            case ast.Call(func=ast.Name(id=name), args=[argument], keywords=[]) if name in cls.FUNCTIONS:
                return Operation(name, (cls._read(argument),))
            case ast.Call(
                func=ast.Name(id="sum"),
                args=[
                    ast.GeneratorExp(
                        elt=term,
                        generators=[
                            ast.comprehension(
                                target=ast.Name(id=index),
                                iter=ast.Call(func=ast.Name(id="range"), args=bounds, keywords=[]),
                                ifs=[],
                                is_async=0,
                            )
                        ],
                    )
                ],
                keywords=[],
            ) if 1 <= len(bounds) <= 2 and index not in cls.RESERVED_NAMES:
                start = cls._read(bounds[0]) if len(bounds) == 2 else Number(0.0)
                return Sum(index, start, cls._read(bounds[-1]), cls._read(term))
            case _:
                raise ValueError(f"{ast.unparse(node)!r} is not valid arithmetic a plot can draw")

    @property
    def variables(self) -> frozenset[str]:
        """The names the formula leaves open."""
        return self.root.variables

    def at(self, values: Values) -> float:
        """The formula's value at `values`; NaN where it has no real value."""
        try:
            return self.root.at(values)
        # Outside a function's domain, or past what a float holds, the plot shows a gap.
        except (ValueError, ArithmeticError):
            return math.nan

    def tree(self) -> Tree:
        """The formula as the JSON tree a widget's page evaluates."""
        return self.root.tree()


# What each operation of a tree computes, as a block is validated. The page redraws from a twin table in
# `scripts/expression.js` as the student moves a slider: change both together.
OPERATIONS = {
    "add": operator.add,
    "sub": operator.sub,
    "mul": operator.mul,
    "div": operator.truediv,
    "floordiv": _floor_division,
    "pow": math.pow,
    "neg": operator.neg,
    **Expression.FUNCTIONS,
}

# A formula the model writes as text: a string in its schema, an `Expression` once validated, its tree once dumped.
Formula = Annotated[
    Expression,
    PlainValidator(Expression.parse, json_schema_input_type=str),
    PlainSerializer(Expression.tree),
]
