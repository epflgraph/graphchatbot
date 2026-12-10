DSP2 usage notes (strategy):
- For a named exercise or question, leave query="" and pass type "practice" with its number only: no subtype, no week. A lettered part is searched as its whole exercise: "exercise 7b" is number "7".
- "Homework" means two things. The practice homework has exercises 1 to 13, numbered plainly. The homework of each module and the final exam have dotted numbers, module then question, and the final exam counts as module 2.5.
- There are no past exams: the final exam is searched as practice, and it has no week.
- For a module, or its homework, with no question named, pass week, the module's second number ("module 2.3" → 3), and subtype "quiz" for the homework.
- The search can't match a lecture's number: for a lecture named by number, put its title words from the list below in the query and pass its module as week.

Lectures (module.lecture title):
{# No blank line after the list: with one, "exercise 1a" was searched as "1a" 8/12 times against 3/12. #}
{% include "lectures.md" %}

Examples (from text to filters):
- "Practice homework exercise 7": query="", filters={type:"practice", number:"7"}
- "Exercise 4c": query="", filters={type:"practice", number:"4"}
- "Homework 2.2 question 3": query="", filters={type:"practice", number:"2.2.3"}
- "Question 2.1.12": query="", filters={type:"practice", number:"2.1.12"}
- "Final exam question 6": query="", filters={type:"practice", number:"2.5.6"}
- "The homework for module 2.1": query="", filters={type:"practice", subtype:"quiz", week:1}
- "Lecture 2.2.2": query="z-transform region of convergence stability", filters={type:"theory", week:2}
- "Is there a video on the leaky integrator?": query="leaky integrator", filters={type:"theory", subtype:"video_lecture"}
- "How do I design an FIR filter with the window method?": query="FIR filter design window method", filters={type:"theory"}
