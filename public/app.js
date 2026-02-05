// State
let notes = [];
let currentNote = null;
let saveTimeout = null;

// Elements
const notesList = document.getElementById('notes-list');
const noteTitle = document.getElementById('note-title');
const noteContent = document.getElementById('note-content');
const relatedNotes = document.getElementById('related-notes');
const searchInput = document.getElementById('search');
const searchResults = document.getElementById('search-results');
const newNoteBtn = document.getElementById('new-note');

// --- API ---

async function fetchNotes() {
  const res = await fetch('/api/notes');
  notes = await res.json();
  renderNotesList();
}

async function fetchNote(id) {
  const res = await fetch(`/api/notes/${id}`);
  return res.json();
}

async function createNote() {
  const res = await fetch('/api/notes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: '', content: ' ' })
  });
  return res.json();
}

async function updateNote(id, data) {
  const res = await fetch(`/api/notes/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

async function deleteNote(id) {
  await fetch(`/api/notes/${id}`, { method: 'DELETE' });
}

async function searchNotes(query) {
  const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
  return res.json();
}

// --- Rendering ---

function renderNotesList() {
  if (notes.length === 0) {
    notesList.innerHTML = '<div class="empty-state">No notes yet</div>';
    return;
  }
  
  notesList.innerHTML = notes.map(note => `
    <div class="note-item ${currentNote?.id === note.id ? 'active' : ''}" data-id="${note.id}">
      <h3>${note.title || 'Untitled'}</h3>
      <p>${note.preview || 'Empty note'}</p>
    </div>
  `).join('');
  
  // Add click handlers
  notesList.querySelectorAll('.note-item').forEach(el => {
    el.addEventListener('click', () => selectNote(parseInt(el.dataset.id)));
  });
}

function renderRelated(related) {
  if (!related || related.length === 0) {
    relatedNotes.innerHTML = '';
    return;
  }
  
  relatedNotes.innerHTML = `
    <h4>Related Notes</h4>
    ${related.map(r => `
      <span class="related-item" data-id="${r.id}">${r.title || 'Untitled'}</span>
    `).join('')}
  `;
  
  relatedNotes.querySelectorAll('.related-item').forEach(el => {
    el.addEventListener('click', () => selectNote(parseInt(el.dataset.id)));
  });
}

function renderSearchResults(results) {
  if (results.length === 0) {
    searchResults.innerHTML = '<div class="empty-state">No results</div>';
    return;
  }
  
  searchResults.innerHTML = results.map(r => `
    <div class="search-result-item" data-id="${r.id}">
      <h4>${r.title || 'Untitled'}</h4>
      <p>${r.snippet || r.preview}</p>
    </div>
  `).join('');
  
  searchResults.querySelectorAll('.search-result-item').forEach(el => {
    el.addEventListener('click', () => {
      selectNote(parseInt(el.dataset.id));
      searchInput.value = '';
      searchResults.classList.add('hidden');
    });
  });
}

// --- Actions ---

async function selectNote(id) {
  // Save current note first
  if (currentNote && (noteTitle.value !== currentNote.title || noteContent.value !== currentNote.content)) {
    await saveCurrentNote();
  }
  
  const note = await fetchNote(id);
  currentNote = note;
  
  noteTitle.value = note.title || '';
  noteContent.value = note.content || '';
  
  renderNotesList();
  renderRelated(note.related);
  
  noteContent.focus();
}

async function saveCurrentNote() {
  if (!currentNote) return;
  
  const title = noteTitle.value;
  const content = noteContent.value;
  
  await updateNote(currentNote.id, { title, content });
  currentNote.title = title;
  currentNote.content = content;
  
  // Refresh list to update previews
  await fetchNotes();
}

function debouncedSave() {
  if (saveTimeout) clearTimeout(saveTimeout);
  saveTimeout = setTimeout(saveCurrentNote, 500);
}

async function handleNewNote() {
  const note = await createNote();
  await fetchNotes();
  await selectNote(note.id);
  noteTitle.focus();
}

// --- Event Listeners ---

newNoteBtn.addEventListener('click', handleNewNote);

noteTitle.addEventListener('input', debouncedSave);
noteContent.addEventListener('input', debouncedSave);

searchInput.addEventListener('input', async (e) => {
  const query = e.target.value.trim();
  
  if (query.length < 2) {
    searchResults.classList.add('hidden');
    return;
  }
  
  const results = await searchNotes(query);
  renderSearchResults(results);
  searchResults.classList.remove('hidden');
});

searchInput.addEventListener('blur', () => {
  // Delay to allow click on results
  setTimeout(() => searchResults.classList.add('hidden'), 200);
});

// Keyboard shortcuts
document.addEventListener('keydown', (e) => {
  // Cmd/Ctrl + N = new note
  if ((e.metaKey || e.ctrlKey) && e.key === 'n') {
    e.preventDefault();
    handleNewNote();
  }
  
  // Cmd/Ctrl + K = focus search
  if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
    e.preventDefault();
    searchInput.focus();
    searchInput.select();
  }
  
  // Escape = close search
  if (e.key === 'Escape') {
    searchResults.classList.add('hidden');
    searchInput.blur();
  }
});

// --- Init ---

fetchNotes().then(() => {
  if (notes.length > 0) {
    selectNote(notes[0].id);
  }
});
