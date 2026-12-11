# point-here

When Claude drives your browser (Claude in Chrome) and you have to read or click something yourself, a sign-in, a
2FA code, a setting only you may change, Claude **points at it** instead of describing it. You get a big numbered box
and an arrow with Claude's words ("click here", "then type the code here"), in a colour picked to stand out against
that page.

![point-here on example.com: a yellow numbered box round a paragraph ("1 read this first") and round a link ("2 then click here"), each with an arrow](docs/example.jpg)

20-second demo, on a sign-in and 2FA page: https://youtube.com/shorts/_9-Snujm2a4

- **Readable on any page:** a 5 px box with a black and white edge, in whichever loud colour (magenta, yellow, cyan,
  lime, orange, red, blue, violet) contrasts most with what the target sits on (WCAG contrast ratio).
- **Never in the way:** clicks go straight through the marks. The × on a label hides that mark, the × on the busy
  banner hides the banner, Esc clears every mark. They follow scrolling and
  resizing, and the first target is scrolled into view.
- **Several at once:** numbered 1, 2, 3 for "this, then this".
- **Robust:** no dependencies, nothing installed in the browser, nothing sent anywhere. It works under a strict
  Content Security Policy, and the page's own CSS can't move or hide it. No pulsing if your system asks for reduced
  motion.

## "An agent is using this tab"

While Claude works in one of your tabs, it marks it busy: a slim yellow banner across the top ("🤖 An agent is using
this tab: please leave it open", and what it is doing) and 🤖 at the start of the tab's title, so you don't close it
mid-task. Clicks pass through the banner and the page doesn't move. Claude takes it away when it is done or hands the
tab to you (`pointHere.busy("...")`, `pointHere.idle()`). There is no "leave page?" dialog: that would block Claude's
own navigation too.

## Install

```
/plugin marketplace add Benjmhart/point-here
/plugin install point-here@point-here
```

It needs [Claude in Chrome](https://code.claude.com/docs/en/chrome). The skill tells Claude when to point; you can
also just ask: "show me where", "point to it".

## How it works

`skills/point-here/point.js` is one self-contained script (about 230 lines). Claude runs it on the page with
`javascript_tool` and calls `pointHere([{ text: "Save changes", label: "click here" }, { sel: "#otp" }])`. Targets are
found by visible text (also placeholders and aria-labels) or by CSS selector, in same-origin iframes too. It returns
what it found, so Claude can say when something wasn't there.

## Test

```
node test/run.mjs
```

It opens the fixture pages in headless Chromium: light, dark, busy and magenta backgrounds, an iframe, a far-down
target, a page whose CSS attacks the overlay, and a strict-CSP page. It checks:
- each target is found and boxed;
- the contrast is high enough;
- clicks pass through;
- scrolling into view, Esc, replacing and clearing all work; a label's × hides its own mark only, and the page never
  sees that click;
- the pulse runs, and stops under reduced motion;
- a mark hides when its target is removed, hidden, covered or scrolled away, comes back with it, and the marks
  clear once every target is gone (scrolled away doesn't count);
- the busy banner shows the reason, lets clicks through, keeps 🤖 on the title (also when the page changes it, and
  only once), its × hides the banner for good (the 🤖 stays), and idle removes both.

CI runs it on every push.

## Licence

MIT

## More tools

- [herdr-queues](https://github.com/Benjmhart/herdr-queues): the sidebar and popup that sort every agent into what needs you now
- [herdr-inandout](https://github.com/Benjmhart/herdr-inandout): back and forward through the herdr workspaces you visited, like a browser
- [herdr-machine-icons](https://github.com/Benjmhart/herdr-machine-icons): one icon per pane for the machine it runs on
- [agent-upgrade](https://github.com/Benjmhart/agent-upgrade): restarts your Claude Code agents onto a new version without losing work
- [agent-refresh](https://github.com/Benjmhart/agent-refresh): an agent low on context saves its handoff, gets a fresh context, and carries on
- [agent-decide](https://github.com/Benjmhart/agent-decide): every question your agents are waiting on, on every machine, answered from one screen
- [agent-next](https://github.com/Benjmhart/agent-next): what every agent means to do next, on one screen: start a job, message it or ask it
- [browser-steering](https://github.com/Benjmhart/browser-steering): your agent drives a browser faster, more accurately and on far fewer tokens
