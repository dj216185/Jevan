# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

People reading or exploring the Bhagavad Gita who want help connecting the text to a question, decision, duty, or season of life. Readers may approach it as scripture, philosophy, study, or personal reflection, and may use English or Hindi on desktop or mobile.

## Product Purpose

Jeewan is a warm, unhurried companion for reading the Bhagavad Gita. Success means a reader can ask what is alive for them, see the actual verses being used, understand the response, and remain free to draw their own conclusion.

## Positioning

Every substantive answer is grounded in verses retrieved before generation; the supporting verse cards appear while the prose is still streaming, and citations connect the response back to the text.

## Operating Context

The primary journey is landing page to opening story to eight-step onboarding to live conversation. Readers can browse chapters, inspect verses, ask for advice, share a read-only conversation, edit memory, and optionally sync a non-sensitive profile through Firebase Authentication and Firestore.

## Capabilities and Constraints

- React/Vite web client with a Hono API and shared Zod contracts.
- Same-origin HTTP and SSE transport in development and production.
- English, Hindi, Tamil, Telugu, and Malayalam interface support, Sanskrit scripture display, light/dark themes, keyboard controls, speech input, reduced-motion support, and email or Google authentication.
- Qdrant retrieval and LLM generation may be degraded independently; health and error states must remain useful.
- The `weighing` onboarding field never persists server-side or enters retrieval embeddings.
- Duty-of-care responses bypass scripture retrieval when a reader may be in crisis.

## Brand Commitments

The product name is Jeewan, from “जीवन” — life. Its localized display names are जीवन in Hindi, ஜீவன் in Tamil, జీవన్ in Telugu, and ജീവൻ in Malayalam. Its voice is warm, attentive, precise, and non-authoritarian: companion, not guru, oracle, or generic chatbot. The established Marigold & Ink identity uses warm paper, deep ink, a restrained marigold accent, and editorial scripture typography without religious kitsch.

## Evidence on Hand

The repository includes the working application, live corpus-backed citations, bilingual copy, onboarding definitions, safety behavior, and the complete product README. It has no testimonials, customer logos, usage claims, or commercial proof; future design must not invent them.

## Product Principles

- Put the source text before generated interpretation.
- Keep reading calmer than chatting.
- Personalize transparently and let readers delete what is remembered.
- Offer teachings and context without prescribing a reader's duty.
- Make every core action comfortable on a phone.

## Accessibility & Inclusion

Maintain keyboard access, visible focus, semantic controls, readable Devanagari shaping, strong contrast, reduced-motion behavior, and touch targets of at least 44 by 44 CSS pixels.
