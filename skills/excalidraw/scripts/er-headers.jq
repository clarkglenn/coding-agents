# ER diagrams only: give each entity's header (the name row above its first divider line) its own
# light colour, so entities are easy to tell apart. Adds a coloured rectangle over the header, in the
# entity's group, right after the entity's rectangle, and moves the name (text bound to the entity)
# onto it: Excalidraw draws bound text together with its container, so the name would otherwise be
# hidden under the header. Arrows stay bound to the entity rectangle.
# Idempotent: a scene that already has header rectangles (customData.erHeader) is left as is.
def palette: ["#a5d8ff", "#b2f2bb", "#ffec99", "#ffc9c9", "#d0bfff", "#ffd8a8", "#99e9f2", "#eebefa", "#c0eb75", "#fcc2d7"];

if any(.elements[]; .customData.erHeader) then . else
  .elements as $e
  | ([$e[] | select(.type == "rectangle" and ((.groupIds // []) | length > 0)) | .id]
     | to_entries | map({(.value): .key}) | add // {}) as $idx
  | .elements = [
      $e[]
      | if $idx[.id] != null then
          . as $r
          | ([$e[] | select(.type == "line" and .groupIds[0] == $r.groupIds[0]) | .y - $r.y] | min // $r.height) as $h
          | ($r | .boundElements |= map(select(.type != "text"))),
            ($r + {
              id: ($r.id + "-header"),
              index: null,
              height: $h,
              backgroundColor: palette[$idx[$r.id] % (palette | length)],
              fillStyle: "solid",
              boundElements: [$r.boundElements[] | select(.type == "text")],
              customData: {erHeader: true}
            })
        elif .type == "text" and $idx[.containerId // ""] != null then
          . as $t
          | ($e[] | select(.id == $t.containerId)) as $r
          | ([$e[] | select(.type == "line" and .groupIds[0] == $r.groupIds[0]) | .y - $r.y] | min // $r.height) as $h
          | .containerId += "-header" | .verticalAlign = "middle" | .y = $r.y + ($h - .height) / 2
        else . end
    ]
end
