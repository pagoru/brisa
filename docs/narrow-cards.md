# Narrow cards and windows

Any card can be made narrow, so nothing in one may depend on its width.

- Look at a card at 260 px, and at the window at 640 px wide.
- Text on one line ends in an ellipsis. In a flex row that takes `min-width: 0`, `overflow: hidden` and `text-overflow: ellipsis` on an element: bare text beside others is cut instead.
- What gives way first: paths, then names. Counts and buttons stay in view.
- A row of controls wraps, with the field on a line of its own (TODO filter, Preview address).
- What another part of the window already says hides: the branch in the Log and Changes bar below 330 px, the file name in the title bar when it has less than 90 px.
- Use container queries, since the window's width says nothing about a card's. `.git`, `.requests` and `.location` are containers.
