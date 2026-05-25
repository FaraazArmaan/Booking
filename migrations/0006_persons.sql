-- Module 1 — Persons: placeholder for the Hybrid customer model (O1).
-- Empty and unused until O1 resolves. If Hybrid wins, users gains a
-- person_id FK pointing here.

CREATE TABLE persons (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text,
    phone text,
    name text,
    created_at timestamptz NOT NULL DEFAULT now()
);
