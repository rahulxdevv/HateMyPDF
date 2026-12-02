---
title: "How to Clean a CSV Before You Import It"
description: "A practical checklist for delimiter problems, duplicate rows, leading zeros, blank cells and quoted fields, using a browser-based CSV workspace."
publishDate: 2026-08-03
tags: ["text", "workflow", "developer"]
draft: false
relatedTools: ["csv-studio", "csv-cleaner", "csv-duplicates", "csv-to-json"]
---

A CSV looks like a spreadsheet that lost its formatting. In practice it is a plain text file with a loose set of conventions, and those conventions are where imports break.

A file exported from one system can contain a byte-order mark, semicolon delimiters, quoted line breaks and dates that look like arithmetic. Opening it in a spreadsheet often hides the damage until the data is already in the wrong columns.

This checklist covers the problems worth fixing before an import. It uses [CSV Studio](/tools/csv-studio), which opens the file in the browser and keeps it there.

## 1. Confirm the delimiter before reading the columns

Comma-separated is only the default. Exports from European locales often use semicolons, and some systems use tabs or pipes. If the first row lands in one column, the delimiter is probably wrong.

CSV Studio samples the first lines and counts separators outside quotes. You can override the choice from the Input panel. The preview should show one header per column, not the entire row in cell A1.

## 2. Check the header row

Some files have no header, some have a title row above the header, and some repeat the header halfway down after a page break.

- Turn off "First row is a header" if the first row is data.
- Remove repeated header rows as ordinary duplicate data if they appear inside the file.
- Rename empty header cells before export. A blank name becomes an awkward JSON key or an unnamed column later.

## 3. Look for a byte-order mark

A UTF-8 BOM is invisible in most editors but appears as a stray character before the first header name. It can turn `id` into `\uFEFFid` and break an import mapping.

A browser parser should strip the BOM at the start of the file. If your spreadsheet still shows a strange character in the first cell, that is the likely cause.

## 4. Do not let a spreadsheet eat leading zeros

ZIP codes, phone numbers, account numbers and product codes often start with zero. A spreadsheet may interpret them as numbers and drop the zero. Dates can be reformatted in ways that change their meaning.

When you export, keep those columns as text. CSV itself has no types; the typing happens in whatever reads the file next. If a downstream system expects a string, preserve the leading zeros in the CSV.

## 5. Check quoted fields and embedded newlines

RFC 4180-style CSV allows a field to contain commas, quotes and line breaks if it is wrapped in double quotes. A quote inside the field is doubled.

This is valid:

```text
name,note
Ada,"Wrote the first algorithm, in 1843"
Grace,"Compiler, COBOL"
```

A naive split on commas turns those records into three or four broken columns. A proper parser tracks whether it is inside quotes, so a comma or newline inside quotes stays in the field.

## 6. Remove empty rows and exact duplicates deliberately

Empty rows are usually safe to remove. Duplicate rows are not always a mistake: two identical line items may be two real purchases.

Before deduplicating, decide what makes a record unique. CSV Studio compares the full row, which is a useful starting point but not a substitute for a real key. If order number and timestamp distinguish the rows, keep them.

## 7. Trim only what should be trimmed

Trimming spaces around values is usually safe. Trimming inside values is not. A name such as `Mary Jane` has a meaningful space; leading spaces in a category label usually do not.

Run "Trim spaces" and then sort or filter the affected column to confirm the result. If a value had intentional leading whitespace, it has now changed.

## 8. Filter before exporting a subset

A filter is not only a viewing convenience. In CSV Studio, the export uses the filtered and sorted view and the columns you have selected. That makes it possible to extract one region, one date range or a few columns without editing the source.

Check the row count in the footer before downloading. "872 rows in view" is easier to verify than opening the file and counting again.

## 9. Choose the export format for the next tool

- **CSV** for another spreadsheet or an import that expects delimited text.
- **TSV** when values contain many commas but few tabs.
- **JSON** for a script or API that expects an array of objects.
- **Markdown** for documentation and pull request notes, not for data interchange.

JSON has its own trap: duplicate column names collapse into one key. Fix the headers first.

## A short pre-import checklist

1. Open the file and confirm the delimiter and header.
2. Scan for a BOM or a stray character in the first cell.
3. Check that quoted commas and line breaks stayed inside their fields.
4. Trim surrounding spaces.
5. Remove empty rows.
6. Decide whether exact duplicate rows are genuinely duplicates.
7. Select only the columns the next tool needs.
8. Export and open the result once more before importing it.

None of this requires uploading the file. [CSV Studio](/tools/csv-studio) runs the parse and export in the tab; [CSV to JSON](/tools/csv-to-json) handles a straight conversion when you do not need the table view.
