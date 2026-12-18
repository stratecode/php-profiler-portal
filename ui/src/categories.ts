// One colour per time category, used everywhere the breakdown is shown.
// Names always accompany the colour (legend, tooltips), colour is never the only cue.
export const CAT_COLOR: Record<string, string> = {
  db: "#ef6b73",
  http: "#f0a23a",
  io: "#4cc38a",
  compile: "#b48ead",
  wait: "#5fb7c9",
  php: "#7a8aa6",
};
export const CAT_HELP: Record<string, string> = {
  db: "PDO, mysqli, pg_*, Redis, Memcached… time inside the driver (query + network wait)",
  http: "curl, Guzzle, sockets: waiting for another service",
  io: "file_get_contents, fopen, fread, unlink…: local disk",
  compile: "include/require: parsing and compiling scripts (opcache off or cold)",
  wait: "sleep, usleep",
  php: "everything else: your PHP code and non-I/O built-ins (CPU)",
};
