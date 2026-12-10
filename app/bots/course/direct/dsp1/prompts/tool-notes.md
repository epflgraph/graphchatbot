DSP1 usage notes (strategy):
- For a named exercise or question, leave query="" and pass type "practice" with its number only: no subtype, no week. A lettered part is searched as its whole exercise: "exercise 7b" is number "7".
- "Homework" means two things. The practice homework has exercises 1 to 13, numbered plainly. The homework of each module and the final exam have dotted numbers, module then question, and the final exam counts as module 1.5.
- There are no past exams: the final exam is searched as practice, and it has no week.
- For a module, or its homework, with no question named, pass week, the module's second number ("module 1.3" → 3), and subtype "quiz" for the homework.
- The search can't match a lecture's number: for a lecture named by number, put its title words from the list below in the query and pass its module as week.

Lectures (module.lecture title):
{# No blank line after the list: with one, "exercise 1a" was searched as "1a" 8/12 times against 3/12. #}
{% include "lectures.md" %}

Examples (from text to filters):
- "Practice homework exercise 7": query="", filters={type:"practice", number:"7"}
- "Exercise 4c": query="", filters={type:"practice", number:"4"}
- "Homework 1.3 question 4": query="", filters={type:"practice", number:"1.3.4"}
- "Question 1.4.7": query="", filters={type:"practice", number:"1.4.7"}
- "Final exam question 3": query="", filters={type:"practice", number:"1.5.3"}
- "The homework for module 1.2": query="", filters={type:"practice", subtype:"quiz", week:2}
- "Lecture 1.3.2": query="DFT definition examples interpreting a DFT plot", filters={type:"theory", week:3}
- "Is there a video on the Karplus-Strong algorithm?": query="Karplus-Strong algorithm", filters={type:"theory", subtype:"video_lecture"}
- "How does zero padding change the DFT?": query="zero padding DFT", filters={type:"theory"}
