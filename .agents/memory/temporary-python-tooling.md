---
name: Temporary Python tooling
description: One-off Python utilities can create root-level project files and system package changes in this PNPM workspace.
---

Installing a temporary Python utility through the managed package flow can initialize a root uv project and add native dependencies to `.replit`, even when the app itself is a PNPM monorepo.

**Why:** A one-off PyMuPDF install generated root Python manifests and changed the workspace's Nix package list.

**How to apply:** Before using Python only for a transient task, check the package install's side effects. Afterward, remove only the generated Python files and environment, and uninstall the added system packages so the app configuration returns to its prior state.