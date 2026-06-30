## Things I got to know off of this:
- Flushing on a performance critical path is likely to result in unwanted delays.
- Buffering and batch flush have become somewhat of a norm nowadays.
- You can of course use a single threaded logger that flushes on ever log, but then you'd have to be sure that you know how much time it'd consume given your persistent storage (nvme, ssd, or hard drive, all would have different times). And even more so you should know that it will block for the duration of that I/O.
- Making a correct, robust and performant logger is more difficult than you'd imagine at first.
- If your system is multi threaded, and your logger is single threaded, you'll have to get a lock for logging, and that lock will very likely become the contention point for the system.

## Some Articles worth reading around this:
[Efficient Logging](https://antoniosbarotsis.github.io/posts/efficient-logging/): Really interesting read about how locking on stderr and stdout led to performance degrade.

[How Logging Slowed My Application](https://nikeshshetty.medium.com/how-logging-slowed-down-my-application-bdcc91d6bad7): This one is not purely logging but a pitfall we tend to fall into very easily.

[NanoLog Paper](https://www.usenix.org/system/files/conference/atc18/atc18-yang.pdf): Have not read it but it's allegedly a really good resource.

[DeepWiki Spdlog](https://deepwiki.com/gabime/spdlog/3-advanced-features): Better diagrams and UML diagrams than I could realistically hope to make in under an hour.
