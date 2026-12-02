---
paths:
  - "**/test_*.py"
  - "**/*_test.py"
  - "**/tests/**/*.py"
  - "**/conftest.py"
---

# Python tests ({{orgName}})

- One behaviour per test; the name says the behaviour and the expectation
  (`test_refund_rejected_when_invoice_already_refunded`).
- Arrange / act / assert, visibly separated. Assert on outcomes the caller can observe, not on
  private calls.
- Use `pytest.mark.parametrize` for input variations instead of loops or copy-pasted tests.
- Fixtures for shared setup, in the nearest `conftest.py`. No test depends on another's order or
  leftovers.
- Mock only at the system's edges (network, clock, external services). Don't mock the unit under
  test or the database layer the test is meant to cover.
- No sleeps to wait for things; use the library's wait or freeze the clock.
- A skipped test cites why and the ticket that will un-skip it. Never skip to make a run green.
- Tests that need live services carry the repo's marker for them, so they stay out of the default run.
