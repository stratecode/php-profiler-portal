# 0006. Class graph as a focus view

## Context
ADR 0003 drew every class and call edge at once. On a real application (190 classes, hundreds of edges) the lines overlap and nothing can be read, even with the 30 heaviest classes.

## Decision
Show one class at a time: its callers on the left, its callees on the right (12 strongest each, the rest as one summed row), edge width and bars as the share of the selected class's inclusive time. Clicking a neighbour moves the focus; there is a back button, a search box and chips for the heaviest classes. It opens on the heaviest class nobody calls (the entry point). The API returns the full graph on request (`max_nodes`), the layout happens in the browser.

## Consequences
Answers "who calls this and what does it spend time on" directly; no global picture of the whole application (the flame graph and the time split cover that). Payload grows with the number of class edges (hundreds, not megabytes). Edge times are the inclusive time of every call path through the edge, as before.
