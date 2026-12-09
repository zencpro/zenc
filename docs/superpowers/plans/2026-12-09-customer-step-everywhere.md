# One Customer step in every booking flow

**Goal:** the owner's Serviço comum Customer step (search + "Novo cliente" button -> form; arrow and Android Back close only the form; the saved customer comes back selected) is THE Customer step of owner Plano, owner Pacote, professional Serviço comum and professional Pacote.

**Architecture:** one controlled component `src/features/customers/CustomerPicker.tsx` (search, button, list, `NewCustomerForm`, "Escolher da lista", saving state and error). The parent owns `adding` so its own Back (arrow and `useStepBack`) closes the form first. The parent passes `create(input) -> {id, fullName}`: `ownerFindOrCreateCustomer` for the owner, the new `professionalFindOrCreateCustomer` (existing RPC `professional_find_or_create_customer`, no migration) for the professional.

**Files:** CustomerPicker (new), `professional-booking.ts` (+ wrapper), `appointment-form.tsx`, `ManualRecurrenceFlow.tsx` (+ its two screens), `PackageSellFlow.tsx` (+ its two screens), `professional-book/CustomerStep.tsx` + `ProfessionalBookFlow.tsx`.

**Tests (TDD, each through "O que agendar?"):** per flow create a customer via the button, continue with it selected, Back/arrow close only the form. Existing tests keep their test ids.

**Behaviour change:** the professional's customer is now created when the form is saved (like the owner's), not inside the booking transaction.
