# CourseCanvas timetable prototype

CourseCanvas is a client-side prototype for planning university course timetables. It runs as a static website with no server, build system, or Node.js runtime.

## Run it

Open `docs/index.html` directly in a modern browser, or serve the repository with any static file server. GitHub Pages publishes the `docs` directory.

## How it is built

- `docs/index.html` contains the semantic application shell and forms.
- `docs/style.css` provides the responsive three-panel desktop layout and stacked mobile layout.
- `docs/app-v3.js` contains the current state model, rendering, program validation, suggestion browser, imports/exports, and persistence.
- `docs/solver-worker.js` retains the worker solver implementation; the UI uses a chunked in-page scheduler so auto-scheduling also works when browsers block local Web Workers.
- `.openai/hosting.json` identifies `docs` as the static publishing directory.

The app has no third-party dependencies. All state is stored in the browser under the `coursecanvas.v1` local-storage key after every state-changing action.

## How it works

- Add courses in the left panel, then drag them into any timetable slot. Drag a scheduled course back to the course bank to unschedule it.
- Courses snap to hourly slots. Their selected duration determines how many slots they occupy.
- Multiple courses may share a slot. An orange count badge opens a compact list of all courses occupying that time.
- Create multiple timetable drafts and switch between them with tabs. Double-click a tab to rename it. Each draft keeps independent placements while sharing the course bank and constraints.
- Undo and redo cover course, draft, placement, and constraint changes. Keyboard shortcuts `Ctrl/Cmd+Z` and `Ctrl/Cmd+Y` are supported.
- Add external course meetings manually or import the CSV format described in `outline.md`. The planner preserves lecture, tutorial, and laboratory groups and reports a constraint failure only when a course has no collision-free valid group combination.
- Import courses to schedule and program requirements separately. Split weekly patterns create multiple draggable meetings, and every meeting in every advertised group must be placed.
- Select a program and semester per draft, or choose **הכל** in either selector. Both selectors default to **הכל**; choosing one program with all semesters uses that program's complete course list, while choosing all programs with one semester combines that semester across programs. The course bank, timetable, imported-course catalog, external constraints, validation, and auto-scheduler follow the resulting course-number set from `programs.csv`.
- The scheduling-problems panel evaluates the selected program with a global group-selection search and explains infeasible or incomplete schedules immediately. Before program data is imported, the planner continues to show all imported courses.
- **Auto schedule** produces ranked, browsable, read-only suggestions without blocking the interface. A suggestion becomes editable only after it is copied into a new draft.
- The top data bar keeps all four UTF-8 CSV imports together. Manual course and external-meeting entry remains available in collapsed disclosure panels.
- Numeric section codes share a family when all but their last digit match. Valid combinations include one compatible group of each advertised type, including laboratories.
- The import summary lists missing course numbers across all semesters and unmatched lecturers. Missing courses are excluded from checks and suggestions.
- Before importing the academic-staff CSV, select how to read filled cells. The default treats them as available hours for all meetings. The blocked option treats filled hours as unavailable for lectures only. Both modes use five weekdays with ten hourly columns each. Previously saved blocked-hour grids retain their lecture-only behavior. Lecturer names are matched to scheduled-course instructors after removing titles such as `ד״ר` and `פרופ״ח`; lecturers absent from the file remain unrestricted. Select a lecturer in the right panel and click timetable cells to edit their possible teaching hours.
- Lecturer availability is a hard constraint in manual validation and auto-scheduling. A meeting is valid only when every matched lecturer is available for its full duration.
- Auto-scheduling searches for up to seven seconds. If it finds a valid timetable, it shows only valid results. Otherwise it previews up to 12 near matches, ranked by the number of failed program/semester checks plus meetings outside lecturer availability. Ties favor fewer unavailable hours, then fewer overlaps. The problems panel lists the affected meetings and hours. Near matches can be copied into editable drafts. The search does not guarantee a minimum.
- Internally scheduled courses can be removed individually; **Reset all data** clears courses, constraints, programs, drafts, suggestions, history, and persisted browser state after confirmation.
- Export all application data as JSON and restore it with **Import JSON**. JSON backup includes every draft, course, placement, and external constraint.

## CSV format

The importer accepts a headerless export (or an optional header) with these leading columns:

```text
course number,course name,section/group,meeting type,Sunday time,Monday time,Tuesday time,Wednesday time,Thursday time,...
```

Each row provides one time range in one weekday column. Repeated rows for the same course, section, and type are combined into a multi-meeting group. Trailing source-system columns are ignored.

## Data model

The version 6 persisted JSON contains structured internal `courses`, external-course `constraints`, lecturer `lecturers` availability, semester-aware `programs`, `drafts`, and `activeDraftId`. Each draft stores its selected program and semester, with empty values representing **הכל**. Internal groups contain draggable meetings with durations; external groups contain fixed day/start/end meetings. Draft placements map meeting IDs to zero-based day and time positions. Older local data and backups remain compatible.

## Browser support

The prototype uses standard HTML5 drag and drop, File/Blob APIs, and localStorage. It is intended for current Chrome, Edge, Firefox, and Safari. Mouse or trackpad interaction is recommended for timetable drag-and-drop.
