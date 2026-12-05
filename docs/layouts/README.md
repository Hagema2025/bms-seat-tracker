# Theatre layout files

The layout builder exports one JSON file for each screen and one `index.json` per venue. The backend can later write the same structure here:

```text
docs/layouts/
└── INTO/
    ├── index.json
    ├── audi-1.json
    └── imax.json
```

`INTO` is the BookMyShow venue code, so each physical theatre location gets its own folder even when several locations belong to the same chain. Each screen file stores its venue, theatre name, screen name, seat categories, ordered row patterns, and flexible screen placement settings. The venue index maps the screen names to those files.

The static pages currently keep edits in browser storage. Download the screen JSON and `index.json` and place them in the venue folder to prepare the repository structure. No backend writes are enabled yet.
