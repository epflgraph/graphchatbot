{% if has_playable_video %}
{% include "list-videos.md" %}
{% else %}
No retrieved video can play in this reply, so `video_numbers` stays empty. A retrieved lecture video is still a document: cite it, and when the student asks for a video, name the lecture it comes from. If no lecture video was retrieved, say so.
{%- endif %}
