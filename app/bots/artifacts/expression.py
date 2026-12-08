import ast
import math
import operator
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Annotated, Self

from pydantic import PlainSerializer, PlainValidator

# The value of each name a formula leaves open.
Values = Mapping[str, float]

# A formula's tree as JSON: a number, a variable's name, or an operation's name followed by its operands.
type Tree = float | str | list[Tree]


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


Node = Number | Variable | Operation


@dataclass(frozen=True)
class Expression:
    """A formula, read once into a tree of whitelisted operations."""

    # Longest formula read.
    MAX_LENGTH = 200
    # The characters a formula is written in; binds decoding only, so LaTeX, `^` and quotes can't be written.
    PATTERN = r"^[a-z0-9_ +\-*/().,]+$"
    # Constants a formula may name.
    CONSTANTS = {"pi": math.pi, "e": math.e}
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
    }
    # Names a formula already gives a meaning to.
    RESERVED_NAMES = frozenset(CONSTANTS) | frozenset(FUNCTIONS)
    # The operation each arithmetic operator stands for.
    BINARY_OPERATIONS = {
        ast.Add: "add",
        ast.Sub: "sub",
        ast.Mult: "mul",
        ast.Div: "div",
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
