---
'@mastra/core': patch
---

Disabled remote EE license validation in all environments, including production. Studio and EE features no longer phone home to the license server or require a valid `MASTRA_LICENSE_KEY`.
