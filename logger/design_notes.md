I don't claim to have covered all the different types of loggers that are out there in the wild, these are just some that come to mind in the limited window we had.

One thing to keep in mind, depending on your backing storage, a `flush`/`fsync` may take anywhere between ~50us to 10's of ms, so knowing your storage, and knowing your system paths of where the logging is going to be used would be the key to choosing the correct method. **You don't always need the most sophisticated solution.**

## Single Threaded Logger
It means the the logger will do all of it's work on the callers thread, meaning the formatting, `flushing`, and `fsync` (if you wanted to be extra sure) will add the time to the caller.
It won't be thread safe, it will be the users reponsibility to make sure only one thread calls it.

### Direct Flush
The logger flushes on each received message. Effectively each messages gets logged to the backing system as the logger receives it. (If you wnat to get nitpicky it'd be in the OS's cache unless fsynced).

#### Pros:
- Trivial to implement.
- Easy to reason about and debug.
- If flushes for each message so in case of process crash mid log, only one log is lost. For power cut, the log messge and anything buffered in the OS's cache are lost.

#### Cons:
- Not thread safe, callers responsibility to ensure that constratint.
- The processing time of the log added to the caller slowing fast operations significantly. Mainly being the `write` syscall.

### Memory Backed
The logger stores a message in a buffer and only flushes it when the buffer is full.

#### Pros:
- Orders of magnitude faster for average case.
- Once again easy to implement as a single threaded implementation.

#### Cons:
- When a buffer gets full (which we have no idea of knowing when), the calling process will have to incure the cost of flushing the whole buffer. If it happens on a hot/fast path, it'll lead to degraded performance.
- On process crash everything in the buffer will be lost.
- Unless we sync in delayed intervals, the logs will remain in the buffer until the buffer fills completely meaning real time logging might take a hit.


## Multi-Threaded Logger
It'll have all the functionality a single threaded logger had, plus it'd have a worker thread that takes care of actually writing the log to the persistent storage.

We won't discuss a case of non buffer-backed one here. For this one we'll assume it'll be buffer-backed, either one buffer per thread or the logger class itself having a buffer that the worker thread drains.

#### Pros:
- A dedicated worker thread is going to be doing the actual work for us. The caller incurs no overhead other than adding their message to the buffer, which for our purposes can be considered instant. (This is considering each thread has it's own buffer)
- Fast enough that you can use it in your hot paths without having to worry about performance penalty.

#### Cons:
- Tricky to implement, and a bit more difficult to debug as well.
- If the worker thread fails or gets nuked for some reason, we stop logging. (So we'd need a mechanism to track the health of that thread and keep it alive).
- Once again, on process crash all the things in the buffer will be lost. On power out, that plus OS's cached stuff will be gone as well.
- For very high velocity the buffer might get overloaded, meaning we would have to drop logs, and/or backpressure. This can happen even if you have more than one buffers.
- The implementation needs to add a shutdown mechansim where they drain the buffer before exiting, otherwise we inadvarently end up losing logs.
- If the buffer is on the log, then we need to have mutext guards around it, leading to the same contention issue we ran into before.
- For per thread buffer the logs need to be time stamped by the thread otherwise it will be interleaved without any specific ordering, rendering the logs usless for cases where the order of operations would have mattered for the user.
