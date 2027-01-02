# The two staff shortcuts: "Agendar para mim" and "Ver meu estabelecimento"

Changes rule 0.3 and ruling D2 of `2026-12-31-dual-role-design.md`, after the user's test of #188 + #189 on 2027-01-01. Everything else there stays. Goes into PR #189. App only: no migration, no Edge Function.

## 0. Decided by the user (2027-01-01, on the mock-ups)

- **0.1** "Ver meu estabelecimento" opens the **customer's home** of the own business (`/home`: "Olá, <name>", next booking, the four customer tabs), not the page a visitor sees. Said and accepted: the home does not show the cover, the services or the team; that page stays for visitors.
- **0.2** The arrow goes back to the **Perfil** (professional) or the **Conta** (owner, partner).
- **0.3** "Agendar para mim" opens a window **"Onde você quer agendar?"**, in the app's usual pop-up style (centred card, X at the top right, a tap outside closes), with two rows: the own business, which starts the booking at the choice of the professional; "Em outro estabelecimento", which opens the hub.
- **0.4** Who has no colleague to book with gets no window: the row opens the hub at once.
- **0.5** The installed app holds one business: the row goes straight to the choice of the professional, and is not shown to who has no colleague.

## 1. What was wrong

- `/business` is the same component a visitor gets (`ShopProfileView`), without a greeting or tabs. Signed-in staff read it as "I am signed out".
- "Agendar para mim" promises a booking and only opened the hub, with nothing telling what to do there.

## 2. Behaviour

### Ver meu estabelecimento
The row pushes `/home`. Shown when it is shown today (owner: not while the setup is pending).

### The arrow (replaces D2)
At the own business, the arrow of the four customer tabs (`/home`, `/book`, `/appointments`, `/profile`) goes to `/settings` or `/my-profile`, the tab where both shortcuts live. Before, they went to `/agenda` or `/my-agenda`. The arrow of `/business` goes to `/home`, as for any customer: found while building, `/home` has a link "Ver página do estabelecimento" and is now the way there. Android's Back follows the same map.

Unchanged: the steps of a booking go back one step, and the first step goes to `/home`, as for any customer (found while building: that arrow did nothing, because another tab cannot be popped to; fixed); the "Meu trabalho" row still opens the agenda; at another business nothing changes.

### Agendar para mim
"Can book here" is true when all of these hold:
- the setup is finished and the business is loaded;
- online booking is on (`selfBooking !== false`): as customers, staff follow the customer's rules (0.8);
- an active professional other than oneself exists (the public list, minus `professionalId` of `get_my_work_place`).

It is **unknown** while the list loads or when it failed.

| Can book here | Web | Installed app |
|---|---|---|
| yes | window with two rows | `/book` |
| no | hub | row not shown |
| unknown | window with two rows | row not shown |

Unknown on the web shows the window because both ways are safe: the booking screen already deals with an empty list and with a failed load.

### Words
| Key | pt | en | es |
|---|---|---|---|
| `staffMenu.whereTitle` | Onde você quer agendar? | Where do you want to book? | ¿Dónde quieres reservar? |
| `staffMenu.hereHint` | Onde você trabalha | Where you work | Donde trabajas |
| `staffMenu.elsewhere` | Em outro estabelecimento | At another business | En otro negocio |
| `staffMenu.elsewhereHint` | Procurar na página da Zenc | Search on the Zenc page | Buscar en la página de Zenc |

The first row's title is **the name of the business alone**. The mock-up said "No Seed Shop teste", which breaks with other names ("No Barbearia do Zé"); "Onde você trabalha" below it replaces "Com um colega seu". Confirmed by the user on 2027-01-01.

## 3. Out of scope
The customer's home itself, the visitor's page, the hub, the database, the notifications.

## 4. Done when
1. The professional and the owner: the row opens `/home` with the greeting and the four tabs; the arrow returns to Perfil / Conta from each of the four tabs.
2. The window opens, closes by the X, by a tap outside and by Back, and each row leads where it says.
3. With no colleague, or with online booking off, there is no window: the hub opens.
4. In the app the row starts the booking, and is absent without a colleague.
5. The browser's Back and Forward between the panel and the customer's home show the right tabs each time.
6. Long business names wrap and do not push the chevron out, at 320, 360, 390 and 1280 px.
