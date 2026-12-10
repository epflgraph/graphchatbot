{% if has_playable_video %}
{% include "list-videos.md" %}
{% else %}
No retrieved video can play in this reply, so `video_numbers` stays empty. A lecture video is still a document: cite it, and name the lecture when the student asks for a video.
{%- endif %}
