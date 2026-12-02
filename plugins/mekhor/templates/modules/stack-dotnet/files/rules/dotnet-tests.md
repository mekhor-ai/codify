---
paths:
  - "**/*Tests/**/*.cs"
  - "**/*Test/**/*.cs"
  - "**/*Tests.cs"
  - "**/*Test.cs"
---

# .NET tests ({{orgName}})

- `MethodName_Condition_ExpectedResult` (or the repo's existing naming): one behaviour per test.
- Arrange / Act / Assert; assert on observable results, using the assertion library the project
  already references.
- `[Theory]` with inline or member data for variations, not copy-pasted `[Fact]`s.
- Mock only external boundaries (HTTP, bus, clock, third-party SDKs). Use the real thing or an
  in-memory/containerised equivalent for the layer under test.
- No `Thread.Sleep`. Inject `TimeProvider` for time.
- Never `[Skip]` a test to make a build green; a skip states why and when it comes back.
