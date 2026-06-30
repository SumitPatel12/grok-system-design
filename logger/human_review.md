First off this was not a distributed logging system that would have been even more complex than this and wayy above my punching weight.

I spent the first 10-15 mins on a single threaded logger and then realized that's too simple of a thing to be of any value. Then jumped to multi-threaded ones, spent 15-20 minutes on questions, requirements, and sketching out a rough outline of the class. Then spend the rest of the 10-15 minutes drawing on the white board a couple of drafts of what the system might look like. Images attached here. They are not completely correct.
All in all I spend all of my time on thinking and then drawing and left little time for implementation, which is ***very bad time management***. I don't I'd have been able to do the implementation even if I had the whole hour, something like this would require a lower level language and I'm not famaliar enough wiht any of those to have written a multi-thread system with atomics.

## The Good:
- The questions I had initially were on point, thinking in systems, threads, load, is a good thing especially the hot/performance path one.
- Asking questions about the backing persistent storage was a good idea.
  - Similarly in the design notes I gave a range of times for different storage systems which is once again a good detail to have.
- Soft failure, logger failing doesn't need to fail the system.
- Thread safety and concurreny is a must for most of the modern systems, even the ones that run on a single machine.
-


## The Bad:
- I didn't do a good job of separating the functional and non-functional requirements.
- The `design_notes` could have been a bit more thorough.
- The diagrams for the logger could have been better:
  - More details, like what each thread does, the worker could have been represented better.
  - The second one, the one with worker, was missing the representation and information for the whole logger class. It's not clear from the diagram what the actual logger class is. The diagram should make it easy to reason about it, not raise more questions.
- Failed to consider backpressure, when the buffer get's full and we inadvarently have to drop messages.
- Failed to consider exit scenario.
- Failed to consider thread synchronization, and how the worker would actually do it's work.
- Conflated `flush` and `fsync`.
- Failed to give exapmles of when a single threaded version is good versus when a multi-threaded buffer backed is good.
- Failed to consider the single point of contention for single class mutex protected logger. (Realized it later, but that's not a good sign).
- Failed to consider snapshotting, for applications that run days on end without ever stopping, the log file grows too big.
- Failed to consider a maximum size for the log file. Ideally after a certain size is reached, one should use a new log file.
  - Maybe each day has it's own, if on a single day the original file gets too big, we start a new one with some good naming conventions.
- Failed to consider querying, logs are so that we can query them later and observe. 
  - Should have at least considered the idea of querying and how fast it would potentially need to be.
- There could have been more but off the top of my head these are the things I can think of.


All in all this was a good reminder that I need to manage time better and really brush up on writing better functional and non-functional reqs, especially after seeing what I did with this one. [-_-]
