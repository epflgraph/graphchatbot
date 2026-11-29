{#- Open WebUI plays a tool-call tag's embeds where the tag stands, and only reads the tag while its opening tag stays on one line. -#}
{% if not player_url -%}
<{{ link }}>
{%- else -%}
<details type="tool_calls" done="true" name="Lecture video" result="A lecture video was shown here." embeds="{{ embeds }}">
<summary>Lecture video</summary>
</details>
{%- if timestamp %}

[▶️ MediaSpace · {{ timestamp }}]({{ link }})
{%- endif %}
{%- endif %}
