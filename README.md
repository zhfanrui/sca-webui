# SCA WebUI - Single Cell Analysis Web Interface

A modern web-based GUI for single-cell RNA sequencing data analysis built with React + FastAPI + Scanpy.

## Features

- **Dual Mode Interface**: 
  - Wizard Mode: Step-by-step guided analysis workflow
  - Explorer Mode: Free interactive exploration with dynamic visualizations

- **Interactive Visualizations**: 
  - UMAP/PCA plots with gene expression coloring
  - QC plots (violin, scatter)
  - Simple analysis plots (barplot, dotplot, violin)

- **Code Export**: 
  - Export analysis as Python scripts
  - Export as Jupyter notebooks
  - Import/export workflow configurations

- **Multiple Data Formats**: 
  - 10x Genomics (.h5)
  - AnnData (.h5ad)
  - Loom (.loom)
  - Matrix Market (.mtx)

## Quick Start

### 1. Backend Setup

```bash
cd backend
pip install -r requirements.txt
python main.py
```

The backend will run on http://localhost:8000

### 2. Frontend Setup

```bash
cd frontend
npm install
npm run dev
```

The frontend will run on http://localhost:3000

### 3. Run Both (Development)

Open two terminals:

**Terminal 1:**
```bash
cd backend
python main.py
```

**Terminal 2:**
```bash
cd frontend
npm run dev
```

Then open http://localhost:3000 in your browser.

## Usage

1. **Create a Project**: Go to Dashboard and create a new project
2. **Upload Data**: Upload your single-cell data file (.h5, .h5ad, .loom, etc.)
3. **Run Analysis**: Follow the wizard through QC → Normalization → PCA → UMAP
4. **Explore**: Switch to Explorer mode for interactive visualization
5. **Export**: Export code or configuration for reproducibility

## Project Structure

```
sca-webui/
├── backend/
│   ├── app/
│   │   ├── api/           # API routes
│   │   ├── core/          # Analysis and plotting modules
│   │   ├── models/        # Data models
│   │   ├── services/      # Business logic
│   │   └── utils/         # Utilities
│   ├── data/              # Local data storage
│   ├── main.py           # FastAPI entry point
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/    # React components
│   │   ├── pages/        # Page components
│   │   ├── stores/       # Zustand state management
│   │   └── types/        # TypeScript types
│   ├── package.json
│   └── vite.config.ts
└── workflows/            # Workflow templates
```

## Technologies

- **Backend**: FastAPI, Scanpy, AnnData, Plotly
- **Frontend**: React, TypeScript, Plotly.js, Zustand, Water.css
- **Data**: Supports all Scanpy-compatible formats

## License

MIT
