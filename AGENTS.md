# General Instructions

Never run any command without my explicit approval.

Never create, edit, delete, rename, move, or modify files or folders without asking me first.

Never run scripts, install packages, or start servers without permission.

Never perform Git operations, including add, commit, push, pull, branch changes, or merges, without approval.

Never make API calls, network requests, or external changes without permission.

Before any action, explain what you plan to do and wait for my approval.

Work one step at a time. Approval for one action does not authorize other actions.

Do not apply fixes or changes automatically.

Explain everything clearly and report only verified results.

My approval is mandatory before every action that changes anything or executes a command.


# Part C: Order Support Internal Tool

## Project Context
Build an internal dashboard for Daily Brew support agents using React, Node.js, Express and CSV data. SQLite is optional.

## Requirements
1. Search orders using customer phone number, order ID or AWB number.
2. Display all customer orders, newest first.
3. Handle support tickets and display the latest order.
4. Generate suggested customer replies that agents can edit before sending.
5. Show alerts for delayed shipments and customers with multiple open tickets.
6. Expand the supplied order data to approximately 1,000 records.
7. Document how the system would perform with 100,000 orders.

## Working Rules
- Work only inside `OrderSupportPartC`.
- Preserve the supplied CSV data.
- Follow the existing project structure where possible.
- Use React for frontend and Node.js/Express for backend.
- Keep the implementation beginner-friendly and explain each step.
- Test every feature before moving forward.
- Do not begin implementation without explaining the approach and receiving my approval.
- Follow all General Instructions above.