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
{% include "reply-videos.md" +%}

{{ render_examples("reply-blocks") }}
