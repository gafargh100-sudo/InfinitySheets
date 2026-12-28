# INFINITY SHEETS

A cross-platform, offline-first spreadsheet application for desktop, tablet, and mobile.

## Product direction

INFINITY SHEETS is a web-first Progressive Web App (PWA). It will be installable on Android, iPhone, Windows, macOS, and Linux, with a responsive interface and local-first workbook storage.

## Planned capabilities

- Multi-sheet workbooks
- Spreadsheet grid with cell editing and keyboard/touch navigation
- Real formula calculation engine
- XLSX and CSV import/export
- Cell formatting, sorting, filtering, and search
- Charts and data analysis
- Offline editing and reliable local persistence
- Optional cloud sync and collaboration in a later phase

## Engineering principles

- Real spreadsheet behavior; never present simulated calculations as real.
- Protect workbook data and make persistence testable.
- Keep the interface usable on small touch screens and desktop.
- Build in verifiable milestones with automated tests.

## First milestone

Open the app on Android and desktop, enter data, calculate core formulas, and save/reopen workbooks without data loss.

## Current status

Repository initialized. Application foundation is being implemented.
