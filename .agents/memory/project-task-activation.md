---
name: Project task activation
description: Task-manager state requirements when the user chooses to execute a proposed task in the main project.
---

A chat instruction to execute a proposed project task did not activate it as a main task. The completion callback only accepts tasks already active in the main project.

**Why:** A requested footer task remained proposed after the user explicitly said to do it here, and the completion callback rejected it as not an active main task.

**How to apply:** Check the task's state before using task completion tracking. If it remains proposed after the user chooses the main project, ask them to accept it through the project task UI; continue code work only when their direct instruction authorizes it.
