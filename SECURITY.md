# Security

**Run only code you trust.** JudgeForge executes submissions locally with your
user permissions. The judge uses separate temporary working directories, timeouts
and byte caps for stdout and stderr. Python runs with `-I -B -u` and Java
defaults to a 256 MB heap limit (`-Xmx256m`).

JudgeForge uses neither an OS or kernel sandbox nor a Docker container.
Malicious code can use absolute paths to read, modify or delete files your
account can access. It can also access the network and launch other processes.

Report vulnerabilities privately to the maintainers. Include reproduction
steps and omit personal data, credentials and hidden test contents.
