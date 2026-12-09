{#- Open WebUI draws a tool-call tag's embeds where the tag stands, and only reads the tag while its opening tag stays on one line. -#}
{% if prediction_question %}{{ prediction_question }}

{% endif %}<details type="tool_calls" done="true" name="Interactive figure" result="An interactive figure was shown here: {{ title }}." embeds="{{ embeds }}">
<summary>Interactive figure</summary>
</details>
