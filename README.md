# Neu community nodes

Each listing lives at the repository root. A graph like `clamp.neu` pairs with `clamp.info` and an optional preview such as `clamp.png`. Neu reads the files directly from GitHub.

## Open the editor

Use Node.js 22 or newer. On macOS, double-click **Edit Nodes.command**. On any platform, run the following from this folder and open the local URL printed in the terminal.

```sh
node editor/server.mjs
```

The editor uses only Node’s built-in modules, listens on the loopback interface and writes to this checkout. Press Control-C in the terminal to stop it. Saving leaves Git commits and publishing to you.

## Edit a listing

- Search by name, file, description, dependency or author. Press ⌘K or Ctrl+K to focus search.
- **Import node** offers new and changed graphs from Neu’s library. You can also pick a `.neu` file anywhere. Check the draft, fill in the description and save with ⌘S or Ctrl+S. A matching file name keeps the existing listing details.
- Edit the display name, file name, category, version, author, description, featured status, dependencies and Markdown readme. Category `TOOL` installs a standalone graph in Neu’s Tools menu. Other categories install modules under `projects/lib`.
- **Replace** changes the graph. **Add image** accepts PNG, GIF and JPEG. The miniature graph shown when there is no image is an editor aid. Only an uploaded image becomes a community preview.
- Changing the file name renames the pair and its matching images and MP4 together. **Delete node** lists the files it will remove for confirmation. Neither operation edits the source library.
- **Review** shows missing or malformed pairs, duplicate graphs and empty graphs. If a file changed outside the editor, refresh from disk before editing it again.

The library picker follows `NEU_HOME`, Neu’s `location.txt` setting or the standard platform location. On macOS the default is `~/Library/Application Support/Neu/library`.

## Before publishing

Inspect the diff for machine-specific paths, credentials and example data. The editor copies the graph as supplied and flags common home-directory paths. Run the catalog check from the repository root.

```sh
node editor/server.mjs --check
```

The check exits with an error for broken pairs. Duplicate and empty graphs produce warnings. It checks file structure without executing workflows or contacting model servers. To run the editor’s tests in temporary folders, use `node --test editor/repository.test.mjs`.
