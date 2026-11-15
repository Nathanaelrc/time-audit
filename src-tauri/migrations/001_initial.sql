CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO settings(key,value) VALUES('theme','system');
CREATE TABLE clients (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL CHECK(length(trim(name)) > 0),
  color TEXT NOT NULL CHECK(length(color) = 7 AND color GLOB '#[0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F]'),
  weekly_goal REAL CHECK(weekly_goal IS NULL OR weekly_goal > 0),
  monthly_goal REAL CHECK(monthly_goal IS NULL OR monthly_goal > 0),
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1))
);
CREATE TABLE tasks (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK(length(trim(name)) > 0),
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
  UNIQUE(id, client_id)
);
CREATE TABLE timer_sessions (
  id TEXT PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  task_id INTEGER NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK(status IN ('running','paused','completed')),
  started_at_ms INTEGER NOT NULL CHECK(started_at_ms > 0),
  active_start_ms INTEGER,
  transition_ms INTEGER NOT NULL,
  elapsed_ms INTEGER NOT NULL DEFAULT 0 CHECK(elapsed_ms >= 0),
  CHECK(transition_ms >= started_at_ms),
  CHECK((status = 'running' AND active_start_ms IS NOT NULL AND active_start_ms = transition_ms)
    OR (status != 'running' AND active_start_ms IS NULL)),
  FOREIGN KEY(task_id, client_id) REFERENCES tasks(id, client_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX one_active_timer ON timer_sessions((1)) WHERE status != 'completed';
CREATE TABLE timer_segments (
  id INTEGER PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES timer_sessions(id) ON DELETE RESTRICT,
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL CHECK(end_ms > start_ms)
);
CREATE TABLE time_entries (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  task_id INTEGER NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  start_ms INTEGER NOT NULL CHECK(start_ms > 0),
  end_ms INTEGER NOT NULL CHECK(end_ms > start_ms),
  duration_ms INTEGER GENERATED ALWAYS AS (end_ms - start_ms) STORED,
  source TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('manual','timer')),
  timer_segment_id INTEGER UNIQUE REFERENCES timer_segments(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY(task_id, client_id) REFERENCES tasks(id, client_id) ON DELETE RESTRICT
);
CREATE INDEX tasks_client ON tasks(client_id, archived);
CREATE INDEX entries_range ON time_entries(start_ms, end_ms);
CREATE INDEX entries_client_range ON time_entries(client_id, start_ms, end_ms);
CREATE INDEX segments_session ON timer_segments(session_id);

CREATE TRIGGER timer_validate_insert BEFORE INSERT ON timer_sessions BEGIN
  SELECT CASE WHEN NEW.status != 'running' OR NEW.elapsed_ms != 0
    OR NEW.started_at_ms != NEW.transition_ms
    THEN RAISE(ABORT, 'Invalid initial timer state') END;
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM clients c JOIN tasks t ON t.client_id = c.id
    WHERE c.id = NEW.client_id AND t.id = NEW.task_id AND c.archived = 0 AND t.archived = 0
  ) THEN RAISE(ABORT, 'Select an active client and task') END;
END;
CREATE TRIGGER timer_validate_update BEFORE UPDATE ON timer_sessions BEGIN
  SELECT CASE WHEN OLD.status = 'completed' OR NEW.transition_ms < OLD.transition_ms
    OR NEW.id != OLD.id OR NEW.client_id != OLD.client_id OR NEW.task_id != OLD.task_id
    OR NEW.started_at_ms != OLD.started_at_ms OR NEW.notes != OLD.notes
    OR NOT ((OLD.status = 'running' AND NEW.status IN ('paused','completed'))
      OR (OLD.status = 'paused' AND NEW.status IN ('running','completed')))
    OR NEW.elapsed_ms != OLD.elapsed_ms + CASE WHEN OLD.status = 'running'
      THEN NEW.transition_ms - OLD.active_start_ms ELSE 0 END
    THEN RAISE(ABORT, 'Invalid timer transition or system clock moved backwards') END;
END;
-- One UPDATE closes the segment and, on stop, publishes every segment atomically.
CREATE TRIGGER timer_transition AFTER UPDATE ON timer_sessions BEGIN
  INSERT INTO timer_segments(session_id, start_ms, end_ms)
    SELECT OLD.id, OLD.active_start_ms, NEW.transition_ms
    WHERE OLD.status = 'running' AND NEW.transition_ms > OLD.active_start_ms;
  INSERT INTO time_entries(client_id, task_id, notes, start_ms, end_ms, source, timer_segment_id)
    SELECT NEW.client_id, NEW.task_id, NEW.notes, s.start_ms, s.end_ms, 'timer', s.id
    FROM timer_segments s WHERE s.session_id = NEW.id AND NEW.status = 'completed';
END;
CREATE TRIGGER prevent_active_client_archive BEFORE UPDATE OF archived ON clients
WHEN NEW.archived = 1 AND EXISTS (
  SELECT 1 FROM timer_sessions WHERE client_id = OLD.id AND status != 'completed'
) BEGIN SELECT RAISE(ABORT, 'Stop the timer before archiving its client'); END;
CREATE TRIGGER prevent_active_task_archive BEFORE UPDATE OF archived ON tasks
WHEN NEW.archived = 1 AND EXISTS (
  SELECT 1 FROM timer_sessions WHERE task_id = OLD.id AND status != 'completed'
) BEGIN SELECT RAISE(ABORT, 'Stop the timer before archiving its task'); END;
