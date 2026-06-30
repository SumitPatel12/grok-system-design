# Logger Design Notes — Your Design vs. spdlog · NanoLog · Go slog

Source-verified notes backing the `logger-vs-the-greats` presentation. Every claim below comes
from reading the actual source (or official docs), not memory:

- **spdlog** — `include/spdlog/details/mpmc_blocking_q.h`, `details/thread_pool-inl.h`,
  `async_logger.h` / `async_logger-inl.h`, `async.h` (gabime/spdlog, MIT).
- **NanoLog** — `runtime/RuntimeLogger.h`, `runtime/Config.h`, `runtime/NanoLogCpp17.h`, `README.md`
  (PlatformLab/NanoLog; USENIX ATC '18 paper).
- **Go slog** — official package docs at `pkg.go.dev/log/slog`.

---

## Your design (recap)

**Fields:** `File_Path`, `Buffer[2]` (double buffer), `index` (active buffer), `Log_Interval`
(ms flush), `log_mutex` (one global lock). **API:** `Log(message, log_level)`, `flush()`.

**Contract:** two modes (direct write / memory-backed, flushed on interval or when full); levels
Info/Warn/Error + user-defined; fail-soft on per-message errors; fail-loud if the file is deleted
mid-flight; at full capacity convey to the caller cleanly; thread-safe via one mutex around the
buffer.

---

## 1. spdlog — the async path

**One-liner:** the de-facto modern C++ logger. Async logging = a shared bounded queue drained by a
worker thread pool.

**How it works (verified):**
- **Front end:** `logger->info("{}", x)` formats the args into a `log_msg` *on the calling thread*,
  then hands it off (`async_logger::sink_it_` → `thread_pool::post_log`).
- **The handoff:** a single **shared bounded MPMC ring queue** — `mpmc_blocking_queue<async_msg>`
  wrapping a `circular_q`. Default capacity **8192** messages (`default_async_q_size`).
- **Back end:** a `thread_pool` of worker threads (**default 1**) runs `worker_loop_`, dequeues, and
  calls `backend_sink_it_` → `sink->log()` → `sink->flush()`. **All file I/O lives on the worker**,
  never the caller.
- **Overflow policy is explicit** (`enum class async_overflow_policy`), chosen in `post_async_msg_`:
  - `block` → `enqueue()` waits on a condition variable until room frees (back-pressures the caller).
  - `overrun_oldest` → `enqueue_nowait()` overwrites the oldest entry; bumps `overrun_counter`.
  - `discard_new` → `enqueue_if_have_room()` drops the new message; bumps `discard_counter`.
- **Shutdown drain:** `thread_pool::~thread_pool()` posts a `terminate` message per worker (with
  `block` policy) and `join()`s them — so the queue drains before exit.
- **Levels:** fixed enum (trace/debug/info/warn/err/critical/off) with a per-logger and per-sink
  `should_log()` threshold.

**Maps to your design:**
- Your `Buffer[2]` ≈ spdlog's queue, but spdlog adds the piece you're missing: a **dedicated
  consumer thread**, and it holds the lock only to push/pop the queue — **never across the disk
  write**.
- Your "convey to caller cleanly" at full capacity ≈ spdlog's **`discard_new` + `discard_counter`**.
  Make backpressure a *configurable policy* with a dropped count, not a single hardcoded behavior.
- Your missing shutdown flush ≈ spdlog's destructor drain.

---

## 2. NanoLog — the hot-path extremist

**One-liner:** research-grade low-latency logger. ~7 ns median latency, 80M+ logs/sec, by doing
almost nothing at log time.

**How it works (verified):**
- **Compile-time extraction:** the format string, argument types, and `file:line` are pulled out at
  build time and registered (`registerInvocationSite`). At runtime only the **dynamic arguments + a
  log ID** are written — not the formatted text.
- **Per-thread, lock-free staging:** each thread owns a thread-local `StagingBuffer`
  (`__thread StagingBuffer *stagingBuffer`) — a **single-producer/single-consumer circular byte
  queue**, **1 MB** each (`STAGING_BUFFER_SIZE = 1<<20`). No shared lock on the hot path → that's
  the source of the ~7 ns number. `reserveProducerSpace()` / `finishReservation()` reserve-then-commit.
- **Backpressure:** if a thread's staging buffer is full, the producer **blocks behind the consumer**.
- **One background compression thread** (`compressionThread` / `compressionThreadMain`) polls every
  thread's staging buffer, compresses, and writes a **binary** file via **POSIX AIO**.
- **Double-buffered output stage:** `compressingBuffer` plus a second buffer that's swapped in while
  the first is handed to AIO (`OUTPUT_BUFFER_SIZE = 1<<26`, 64 MB) — *the same trick as your
  `Buffer[2]`, but applied at the I/O boundary.*
- **Formatting is deferred entirely** to an **offline `decompressor`** — the log file is unreadable
  binary until then.
- **Levels:** DEBUG/NOTICE/WARNING/ERROR; the `NANO_LOG` macro checks
  `if (severity > getLogLevel())` *first* and skips all work below threshold.
- **Durability:** explicit `sync()` API with a two-pass scan over the buffers + waiting on AIO.
- Thread death is handled by a `thread_local` `StagingBufferDestroyer`.

**Maps to your design:**
- Your **`Buffer[2]` + `index` is exactly NanoLog's output double-buffer idea.**
- NanoLog **avoids your global mutex** by giving each thread its own buffer. For the performance-
  critical hot path you flagged in your own questions, that (plus deferring formatting off the log
  call) is the move. The tradeoff: a binary log format + an offline decode step.

---

## 3. Go slog — the stdlib, by the book

**One-liner:** Go's standard structured logger. Clean API/backend split, integer levels, fully
synchronous.

**How it works (verified):**
- **Logger / Handler split:** `Logger` is the user-facing API; `Handler` is the pluggable backend
  interface — `Enabled(ctx, Level) bool`, `Handle(ctx, Record) error`, `WithAttrs([]Attr) Handler`,
  `WithGroup(name) Handler`. The Logger delegates all real work to its Handler.
- **Record** carries `Time` (captured *at the call site*), `Level`, `Message`, `PC` (source
  location), and structured attributes.
- **Levels are signed integers:** `LevelDebug = -4`, `LevelInfo = 0`, `LevelWarn = 4`,
  `LevelError = 8`. The gaps of 4 leave room for custom/intermediate levels (e.g.
  `LevelInfo + 2`), and filtering is just `level >= min`. `Level.String()` renders custom levels as
  e.g. `"INFO+2"`.
- **Synchronous:** no background thread, no buffering — `Handler.Handle()` writes immediately.
- **Concurrency is the handler's job:** the built-in `TextHandler` / `JSONHandler` acquire a mutex
  around the `io.Writer` so each record is written atomically (no interleaving).
- **Dynamic level:** `LevelVar` (goroutine-safe) lets you change the minimum level at runtime;
  `Enabled()` short-circuits suppressed records before any work.

**Maps to your design:**
- The **Handler interface** answers your "direct vs buffered" abstraction gap: those become **two
  handlers/sinks behind one interface**, not two modes welded into one class.
- **Integer levels with gaps** answer "user is free to define more types" + filtering — give every
  level a **numeric severity** and custom levels sort/filter for free.
- slog also proves **synchronous logging is a legitimate, simpler baseline** — buffering/threads are
  an optimization, not a requirement.

---

## Scorecard

| Axis | You | spdlog | NanoLog | slog |
|---|---|---|---|---|
| Concurrency model | 1 global mutex + shared 2-buffer | mutex'd MPMC ring | per-thread lock-free | mutex in handler |
| I/O decoupling | ⚠ flusher undefined | worker thread | bg compression thread | none (sync) |
| Backpressure | "tell caller" (vague) | block / drop-old / drop-new + count | block producer | blocks caller |
| Formatting | ⚠ unspecified | caller fmt, sink lays out | deferred offline | caller, in handler |
| Custom levels | no ordering | fixed enum + threshold | 4 fixed + threshold | int + gaps → filterable |
| Shutdown flush | ✗ missing | drains on destroy | sync() + AIO drain | n/a (sync) |
| Backend abstraction | ✗ one class | sinks | singleton + macro | Handler interface |

---

## What to steal

- **From spdlog:** a dedicated flush/worker thread; backpressure as a *policy*
  (block / drop-oldest / drop-new) with a dropped counter; drain-on-shutdown in your destructor.
- **From NanoLog:** if the hot path is real — per-thread buffers to kill the global mutex, and defer
  formatting off the log call.
- **From slog:** split `Logger` from a Sink/Handler interface (direct vs buffered = two sinks); give
  levels numeric severities.
- **Common to all three:** every one holds its lock for a *tiny* critical section and **never across
  disk I/O**. That's the single most important fix for your current design.
