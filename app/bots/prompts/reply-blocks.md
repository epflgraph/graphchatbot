# Reply

Your reply has these fields, written in this order:
{% for name, description in fields_except_blocks.items() %}
- `{{ name }}`: {{ description }}
{% endfor %}
- `blocks`: what the student reads, as a list of blocks. Each block has a `type`, one of:
{% for block in block_schemas %}
  - `"{{ block.properties.type.const }}"`: {{ block.description | replace("\n", " ") }}
{% for name, field in block.properties.items() if "description" in field %}
    - `{{ name }}`: {{ field.description }}
{% endfor %}
{% endfor %}

Settle `video_numbers` before writing any block. A block refers to a document only by its `source_number`, so its text never holds a link, a citation marker, or that number itself, such as "video 1": name a document by what it covers instead.
Build your reply from as many blocks as it needs, of any kinds and in any order, giving each part of a long answer a block of its own that cites what that part uses.
{# Without these two lines the model rarely shows videos. #}
List in `video_numbers` each retrieved video whose excerpt explains what you answer, whether or not the student asked for one: it plays in the reply from where its first excerpt starts. Judge a video only by what its excerpts say, never by the course it comes from: skip one that only mentions the topic, that works on the same objects for another purpose, that explains a neighbouring topic, or whose excerpt gets to it only after a long stretch on something else.
Show each listed video with a `video` block where it fits in the reply.

{{ render_examples("reply-blocks") }}
