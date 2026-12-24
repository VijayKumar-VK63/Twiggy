# Architecture

## Auth and profile

SQLite stores users and tokens:

- `users` columns: `id`, `created_at`, `diet`, `allergens`, `city`, `budget`, `email`, `password_hash`, `address`, `lat`, `lng`.
- `tokens` columns: `token_hash`, `user_id`, `created_at`.

The client obtains a raw token from signup, login, or the eval token endpoint. Only the SHA-256 hash of the token is stored in `tokens`. Requests send `Authorization: Bearer <token>`; the API hashes the presented token, looks up `tokens.token_hash`, and joins to `users` to identify the user. Each call issues a new token, and the raw token is returned once.

Passwords are stored as salted scrypt hashes in `users.password_hash`. Email addresses are stored lowercased and trimmed.

User coordinates come from the city centre table keyed by the six allowed cities, so `lat` and `lng` are city-centre values rather than geocoded addresses.

## Diagram

To be drawn at Stage 3

## Trade-offs

- SQLite keeps the demo self-contained and simple to run with no external database service.
- scrypt is built into Node and avoids native build dependencies compared with argon2 or bcrypt.
- Addresses are stored as text without geocoding, so coordinates are approximate city-centre locations.
