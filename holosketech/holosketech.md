# HoloSketch AI — Project Documentation

## Project Name
HoloSketch AI — Draw The Future In Air

---

# Project Overview

HoloSketch AI is a futuristic AI-powered holographic drawing platform that combines:

- Real-time drawing
- Gesture recognition
- Particle effects
- AI interaction
- Neon cyberpunk visuals
- Multi-layer canvas rendering

The system allows users to draw using traditional mouse/touch input and hand gestures through a live camera feed.

Source Reference: :contentReference[oaicite:0]{index=0}

---

# Core Features

## 1. Advanced Drawing System

Users can draw with:

- Pen tool
- Brush tool
- Neon brush
- Eraser

Features include:

- Glow effects
- Opacity control
- Dynamic brush sizes
- Smooth strokes
- Real-time rendering

---

## 2. Shape Drawing Tools

Supported shapes:

- Rectangle
- Circle
- Triangle
- Line
- Arrow
- Star

Features:

- Shape preview
- Gradient fills
- Holographic fill modes
- Glass effects

---

## 3. Gesture Control System

The application supports camera-based gesture interaction.

Supported gestures:

| Gesture | Action |
|---|---|
| ☝ Index Finger | Draw |
| ✊ Pinch | Change Color |
| ✌️ Peace | Change Tool |
| 🖐 Open Palm | Erase All |

---

# Palm Erase Shockwave System

One of the most advanced features.

When an open palm is detected:

- Entire canvas is erased
- Shockwave rings appear
- Neon particles explode outward
- HUD warning activates
- Holographic flash overlay appears

Source Reference: :contentReference[oaicite:1]{index=1}

---

# AI Features

Built-in AI tools include:

## AI Beautify
Enhances canvas glow and atmosphere.

## AI Suggestions
Provides artistic suggestions.

## AI Shape Detection
Assists users while drawing shapes.

---

# UI/UX Features

## Cyberpunk Theme

The application uses:

- Neon cyan
- Purple glow
- Pink holographic highlights
- Glassmorphism
- Orbitron typography

---

## Responsive Layout

Supports:

- Desktop
- Tablet
- Touch devices

---

# Canvas Architecture

The system uses multiple layered canvases:

| Canvas | Purpose |
|---|---|
| draw-canvas | Main drawing |
| overlay-canvas | Shape previews |
| particle-canvas | Particle effects |
| erase-canvas | Shockwave rendering |
| cam-canvas | Gesture visualization |

---

# Particle Engine

Features:

- Real-time particles
- Neon glow particles
- Physics simulation
- Dynamic particle spawning

---

# Export System

Users can export artwork as:

- PNG
- JPG
- SVG
- Clipboard copy

---

# History System

Supports:

- Undo
- Redo
- Action history tracking

---

# Layer System

Users can:

- Add layers
- Manage layers
- Switch between layers

---

# Keyboard Shortcuts

| Key | Action |
|---|---|
| P | Pen |
| B | Brush |
| N | Neon |
| E | Eraser |
| R | Rectangle |
| C | Circle |
| T | Triangle |
| L | Line |
| S | Star |
| F | Fill |
| X | Text |
| V | Select |
| Ctrl + Z | Undo |
| Ctrl + Y | Redo |

---

# Technologies Used

## Frontend

- HTML5
- CSS3
- Vanilla JavaScript

## Graphics

- HTML5 Canvas API

## Effects

- Glow rendering
- Particle system
- Shockwave animations

## Gesture Recognition

- Camera API
- Hand landmark detection
- Real-time tracking

---

# Performance Optimizations

The project includes:

- requestAnimationFrame rendering
- Optimized particle filtering
- Layered rendering system
- Efficient animation loops

---

# Recommended Folder Structure

```bash
/project
│
├── index.html
├── styles/
│   └── main.css
│
├── scripts/
│   ├── canvas-engine.js
│   ├── particle-engine.js
│   ├── gesture-system.js
│   ├── ai-system.js
│   └── export-system.js
│
├── docs/
│   ├── README.md
│   ├── CHANGELOG.md
│   └── CLAUDE_RULES.md
│
└── assets/
    ├── icons/
    ├── fonts/
    └── images/

# Claude Context Rules

## Core Context Policy

- Never store task-specific context inside CLAUDE.md
- Keep CLAUDE.md minimal and lightweight
- Use CLAUDE.md only for permanent global project rules

---

## Modular Documentation System

For every major task, feature, or subsystem:

- Create a separate .md file
- Store documentation in the correct folder
- Never merge unrelated contexts

Example structure:

```bash
/docs
/tasks
/features
/memory
```

---

## File Usage Rules

### /tasks
Contains active task documentation.

Examples:
- task-gesture-controls.md
- task-neon-renderer.md
- task-mobile-ui.md

### /features
Contains isolated feature systems.

Examples:
- feature-particle-engine.md
- feature-ai-drawing.md
- feature-layer-system.md

### /memory
Contains long-term project memory.

Examples:
- architecture.md
- decisions.md
- known-bugs.md

### /docs
Contains stable project documentation.

Examples:
- api-design.md
- rendering-pipeline.md
- deployment.md

---

## Context Isolation Rules

- Never append massive outputs into CLAUDE.md
- Never duplicate the same information across files
- Only load files relevant to the current task
- Avoid unnecessary repository-wide context loading

---

## Workflow Rules

Before starting any task:

1. Search for an existing related .md file
2. Create a new scoped .md file if needed
3. Read only required documentation
4. Update only relevant files
5. Archive completed task files when finished

---

## Token Optimization Rules

- Reference existing files instead of rewriting content
- Avoid bloated summaries
- Keep markdown files scoped and modular
- Prefer small specialized files over large centralized files

---

## Output Behavior

When completing work:

- Update only related markdown files
- Keep documentation concise
- Avoid generating unnecessary documentation
- Never dump session memory into CLAUDE.md
