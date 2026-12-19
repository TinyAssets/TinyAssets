# Export stream completion as built (2026-12-19)

The restore location test drove an owner export to create a backup. Its loop
stopped on any response without a final cursor, even a JSON refusal or a header
alone. It also fell through on the last retry. Finding a stored root later
cannot show that this export reached its end.

Both Doors tests now use one reader. Each response must be a successful
newline-delimited export. The reader follows the last cursor with its export ID
and returns only at the end line. Exhausting the existing wait fails the test.
The tests still check the owner's content and the located root separately.
No production or wire change.
