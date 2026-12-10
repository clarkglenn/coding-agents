# Clean, non-hand-drawn style for an Excalidraw scene, and embed the scene when rendered to SVG.
#   roughness 0      -> straight lines and crisp shapes ("architect")
#   fontFamily 6     -> Nunito, a clean sans that Excalidraw embeds in the SVG (5 = hand-drawn Excalifont)
#   roundness null   -> straight line segments instead of curved arrows
#   solid fill       -> shapes without a colour get a light grey one, so they stand out from the page and
#                       can be selected by clicking anywhere inside them in the editor (a transparent shape
#                       only reacts on its border). mermaid's white (#ffffff) counts as "no colour".
#   triangle heads   -> mermaid's open "arrow" heads become filled "triangle" ones; other heads
#                       (e.g. erDiagram crow's feet) are kept.
.appState.exportEmbedScene = true
| .elements |= map(
    .roughness = 0
    | if .type == "text" then .fontFamily = 6 else . end
    | if .type == "arrow" or .type == "line" then .roundness = null else . end
    | if .type == "arrow" then
        (.startArrowhead, .endArrowhead) |= (if . == "arrow" then "triangle" else . end)
      else . end
    | if (.type == "rectangle" or .type == "ellipse" or .type == "diamond")
         and (.backgroundColor == null or .backgroundColor == "transparent" or .backgroundColor == "#ffffff")
      then .backgroundColor = "#f1f3f5" | .fillStyle = "solid"
      else . end
  )
