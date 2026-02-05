const express = require('express');
const Database = require('better-sqlite3');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Initialize database
const db = new Database('notes.db');

// Setup schema
db.exec(`
  CREATE TABLE IF NOT EXISTS notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT DEFAULT '',
    content TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
    title, content, content='notes', content_rowid='id'
  );

  -- Triggers to keep FTS in sync
  CREATE TRIGGER IF NOT EXISTS notes_ai AFTER INSERT ON notes BEGIN
    INSERT INTO notes_fts(rowid, title, content) VALUES (new.id, new.title, new.content);
  END;

  CREATE TRIGGER IF NOT EXISTS notes_ad AFTER DELETE ON notes BEGIN
    INSERT INTO notes_fts(notes_fts, rowid, title, content) VALUES('delete', old.id, old.title, old.content);
  END;

  CREATE TRIGGER IF NOT EXISTS notes_au AFTER UPDATE ON notes BEGIN
    INSERT INTO notes_fts(notes_fts, rowid, title, content) VALUES('delete', old.id, old.title, old.content);
    INSERT INTO notes_fts(rowid, title, content) VALUES (new.id, new.title, new.content);
  END;

  -- Keywords table for cross-linking
  CREATE TABLE IF NOT EXISTS keywords (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    note_id INTEGER NOT NULL,
    keyword TEXT NOT NULL,
    FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_keywords_keyword ON keywords(keyword);
  CREATE INDEX IF NOT EXISTS idx_keywords_note ON keywords(note_id);
`);

app.use(express.json());
app.use(express.static('public'));

// --- API Routes ---

// Get all notes (lightweight list)
app.get('/api/notes', (req, res) => {
  const notes = db.prepare(`
    SELECT id, title, substr(content, 1, 100) as preview, created_at, updated_at 
    FROM notes ORDER BY updated_at DESC
  `).all();
  res.json(notes);
});

// Get single note with related notes
app.get('/api/notes/:id', (req, res) => {
  const note = db.prepare('SELECT * FROM notes WHERE id = ?').get(req.params.id);
  if (!note) return res.status(404).json({ error: 'Note not found' });
  
  // Find related notes via shared keywords
  const related = db.prepare(`
    SELECT DISTINCT n.id, n.title, substr(n.content, 1, 100) as preview
    FROM notes n
    JOIN keywords k1 ON n.id = k1.note_id
    JOIN keywords k2 ON k1.keyword = k2.keyword
    WHERE k2.note_id = ? AND n.id != ?
    LIMIT 5
  `).all(req.params.id, req.params.id);
  
  res.json({ ...note, related });
});

// Create note
app.post('/api/notes', (req, res) => {
  const { title = '', content } = req.body;
  if (!content) return res.status(400).json({ error: 'Content required' });
  
  const result = db.prepare('INSERT INTO notes (title, content) VALUES (?, ?)').run(title, content);
  const note = db.prepare('SELECT * FROM notes WHERE id = ?').get(result.lastInsertRowid);
  
  // Extract and store keywords
  extractKeywords(note.id, title + ' ' + content);
  
  res.status(201).json(note);
});

// Update note
app.put('/api/notes/:id', (req, res) => {
  const { title, content } = req.body;
  const existing = db.prepare('SELECT * FROM notes WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Note not found' });
  
  db.prepare(`
    UPDATE notes SET title = ?, content = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
  `).run(title ?? existing.title, content ?? existing.content, req.params.id);
  
  // Re-extract keywords
  db.prepare('DELETE FROM keywords WHERE note_id = ?').run(req.params.id);
  extractKeywords(req.params.id, (title ?? existing.title) + ' ' + (content ?? existing.content));
  
  const note = db.prepare('SELECT * FROM notes WHERE id = ?').get(req.params.id);
  res.json(note);
});

// Delete note
app.delete('/api/notes/:id', (req, res) => {
  const result = db.prepare('DELETE FROM notes WHERE id = ?').run(req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'Note not found' });
  res.status(204).send();
});

// Search notes
app.get('/api/search', (req, res) => {
  const { q } = req.query;
  if (!q) return res.json([]);
  
  const notes = db.prepare(`
    SELECT n.id, n.title, substr(n.content, 1, 150) as preview,
           snippet(notes_fts, 1, '<mark>', '</mark>', '...', 32) as snippet
    FROM notes_fts
    JOIN notes n ON notes_fts.rowid = n.id
    WHERE notes_fts MATCH ?
    ORDER BY rank
    LIMIT 20
  `).all(q + '*');
  
  res.json(notes);
});

// --- Keyword Extraction ---

function extractKeywords(noteId, text) {
  // Simple keyword extraction: words 4+ chars, lowercase, deduplicated
  const stopwords = new Set(['this', 'that', 'with', 'from', 'have', 'been', 'were', 'they', 'their', 'what', 'when', 'where', 'which', 'while', 'about', 'would', 'could', 'should', 'there', 'these', 'those', 'being', 'other']);
  
  const words = text.toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 4 && !stopwords.has(w));
  
  const unique = [...new Set(words)];
  const insert = db.prepare('INSERT INTO keywords (note_id, keyword) VALUES (?, ?)');
  
  for (const keyword of unique.slice(0, 50)) { // Max 50 keywords per note
    insert.run(noteId, keyword);
  }
}

// Serve the app
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Blank Notes running at http://localhost:${PORT}`);
});
