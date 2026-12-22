# Deployment Documentation

## Purpose

Home for deployment, hosting, CI/CD, and operations documentation.

## Documents

- [`local-development.md`](local-development.md): Requirements, installation, local development, code quality commands, deployment notes, and maintenance rules.

## When Netlify builds

`scripts/netlify/should-build.mjs` runs before every build of both Netlify sites. A site is built only when a file it
publishes has changed: `demo/` builds demo.teknoify.com and teknoify.com (which serves `/demo/` too), docs, tests and
workflows build neither, everything else builds teknoify.com. When the script is in doubt it builds. Skipped builds show
as "Canceled" in Netlify; "Trigger deploy" there always builds.

## What belongs here

Deployment runbooks, environment notes, release procedures, and CI/CD documentation.

## What does not belong here yet

Workflow changes, package script edits, runtime deployment rewrites, or broad formatting updates.

## Migration status

Local development documentation has been moved here; no runtime files have been moved.
