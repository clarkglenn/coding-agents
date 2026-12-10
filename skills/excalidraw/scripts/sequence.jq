# Sequence diagrams only. Run before clean.jq.
# 1. Spacing: mermaid wraps message labels to fit a fixed gap between participants. Where a label
#    fits on one line in a gap of at most $MAX_GAP, the gap is widened (if needed) and the label
#    unwrapped. Wider labels stay wrapped. Labels of messages that skip participants are unwrapped
#    only if they already fit across the gaps they span.
# 2. Colour: each participant (a named box centred on a lifeline, a vertical line) gets its own
#    border and light fill, in lifeline order from left to right; its top and bottom boxes and its
#    activation bars share it. Notes and other boxes are left alone.
# Safe to run more than once.
def MAX_GAP: 450;   # widest gap between two lifelines we widen to
def PAD: 120;       # room beside a label so the arrow line and head stay visible
def SLACK: 1.05;    # label widths are measured in Excalifont; clean.jq switches to Nunito
def palette: [
  {s: "#be4bdb", b: "#f8f0fc"}, {s: "#12b886", b: "#e6fcf5"}, {s: "#228be6", b: "#e7f5ff"},
  {s: "#fd7e14", b: "#fff4e6"}, {s: "#fa5252", b: "#fff5f5"}, {s: "#15aabf", b: "#e3fafc"},
  {s: "#fab005", b: "#fff9db"}, {s: "#4c6ef5", b: "#edf2ff"}
];
def cx: .x + .width / 2;
def nearest($L; $x): $L | to_entries | min_by((.value - $x) | fabs) | .key;

([.elements[] | select(.type == "line" and .width == 0) | .x] | unique) as $L
| if ($L | length) < 2 then . else
  ([range(0; ($L | length) - 1) as $k | $L[$k + 1] - $L[$k]]) as $G
  | (.elements | map({key: .id, value: .}) | from_entries) as $byId
  # one entry per two-point arrow with a label: which lanes it joins, and its one-line label
  | [ .elements[]
      | select(.type == "arrow" and (.points | length) == 2)
      | . as $a
      | ([.boundElements[]? | select(.type == "text") | $byId[.id]] | first) as $t
      | select($t != null)
      | ($t.text | split("\n")) as $lines
      | ($t.width / ($lines | map(length) | max)) as $charW
      | ($lines | join(" ")) as $one
      | (($one | length) * $charW * SLACK) as $w1
      | nearest($L; $a.x + $a.points[0][0]) as $i
      | nearest($L; $a.x + $a.points[1][0]) as $j
      | ([$i, $j] | min) as $lo | ([$i, $j] | max) as $hi
      | select($lo != $hi)
      | ($w1 + PAD) as $need
      | {text: $t.id, $lo, $hi, $need, $one, $w1, lineH: ($t.height / ($lines | length)),
         unwrap: (($lines | length) > 1 and
                  (if $hi == $lo + 1 then $need <= MAX_GAP else $need <= ($G[$lo:$hi] | add) end))}
    ] as $msgs
  | (reduce ($msgs[] | select(.unwrap and .hi == .lo + 1)) as $m ($G;
       .[$m.lo] = ([.[$m.lo], $m.need] | max))) as $newG
  | ([range(0; $L | length) as $k | [range(0; $k) as $m | $newG[$m] - $G[$m]] | add // 0]) as $shift
  | ($msgs | map({key: .text, value: .}) | from_entries) as $byText
  | ([range(0; $L | length) as $k | $L[$k] + $shift[$k]]) as $NL
  | def sx($x): $x + $shift[nearest($L; $x)];
    .elements |= map(
      if .type == "arrow" and (.points | length) == 2 then
        sx(.x + .points[0][0]) as $x0 | sx(.x + .points[1][0]) as $x1
        | .x = $x0 | .points = [[0, 0], [$x1 - $x0, .points[1][1] - .points[0][1]]] | .width = (($x1 - $x0) | fabs)
      elif .type == "arrow" then .x = sx(.x)
      else .x += $shift[nearest($L; cx)] end
    )
  | (.elements | map(select(.type == "arrow")) | map({key: .id, value: {mid: (.x + .points[1][0] / 2), y: .y}}) | from_entries) as $arrows
  | .elements |= map(
      if .type == "text" and $arrows[.containerId // ""] != null then
        $arrows[.containerId] as $a | $byText[.id] as $m
        | if $m != null and $m.unwrap then
            .text = $m.one | .originalText = $m.one | .width = $m.w1 | .height = $m.lineH | .y = $a.y - $m.lineH / 2
          else . end
        | .x = $a.mid - .width / 2
      elif .type == "rectangle" then
        nearest($NL; cx) as $k | palette[$k % (palette | length)] as $p
        | if any(.boundElements[]?; .type == "text") and ((cx - $NL[$k]) | fabs) >= 1 then .
          else .strokeColor = $p.s | .backgroundColor = $p.b | .fillStyle = "solid" end
      else . end
    )
  end
