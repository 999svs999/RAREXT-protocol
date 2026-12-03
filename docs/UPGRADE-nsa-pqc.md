# What the NSA’s post-quantum warning actually says — and what Anthropic’s “encryption break” actually is

**The NSA wants national-security systems off quantum-vulnerable cryptography, now. Anthropic’s lattice result is a real theoretical advance, but its own paper calls the algorithm “galactic.” Here is the sourced version of the story.**

*Upgraded from the Digital Trends report by Sudhanshu Kumar Mangalam, published 2 December 2026. Re-reported against primary sources; every factual sentence is bound to a verbatim excerpt in the claim ledger.*

Original: [NSA wants an urgent move to post-quantum encryption, and it seems AI is the big scare](https://www.digitaltrends.com/computing/nsa-calls-for-quantum-resistant-encryption/) — Digital Trends, Sudhanshu Kumar Mangalam, published 2026-12-02.

**Verification receipt.** `86a324d2ad59ec76` article · `f5540aa01c2cbe04` sources · `e10aa5e979281e8d` cache root · 18 sources · 68 verbatim quotes · 50/50 factual blocks cited. Run `npm run verify:article-upgrade` to recompute.

## The short version

On 2 December 2026, the NSA told owners, operators, and vendors of National Security Systems to “immediately accelerate” the transition to post-quantum cryptography. [S1](#source-S1)

The same day it published a seven-page cybersecurity advisory, “Immediate Actions to Push Toward Post-Quantum” (PP-26-4956), which names CNSA 2.0 and the specific algorithms to use. [S2](#source-S2)

Anthropic’s four papers, released on 30 November 2026, describe a quantum, quasi-polynomial-time algorithm against certain structured module-lattice problems. [S11](#source-S11)[S13](#source-S13)

The paper itself calls the algorithms “galactic” and says they are “not practical” for the parameter sets of ML-KEM and ML-DSA. [S12](#source-S12)

The accurate framing is therefore narrower than “AI broke encryption.” A theoretical result lowered long-term confidence in one family of post-quantum cryptography. The operational reason to migrate now is older: adversaries are already storing ciphertext for later decryption.

## What the NSA actually published

The press release is titled “NSA Advises Immediate Transition to Post-Quantum Cryptography to Protect National Security.” [S1](#source-S1)

Its operative sentence is direct: NSS owners, operators, and vendors should “immediately accelerate” the transition. [S1](#source-S1)

The advisory is “Immediate Actions to Push Toward Post-Quantum,” PP-26-4956, version 1.0, dated December 2026. [S2](#source-S2)

The NSA attributes the new concern to “Frontier SI companies” that “have engaged with the U.S. government to responsibly disclose recent discoveries that impact the security of some cryptographic systems currently in use.” [S1](#source-S1)

That is not the same as saying a named AI model broke a deployed standard. The sentence attributes a disclosure, not a practical break.

“SI” is the government’s shorthand for superintelligence; the CISA joint statement uses the phrase “Super Intelligence (SI).” [S6](#source-S6)

The release repeats the older warning: “Adversaries are already collecting encrypted information to decrypt once the capabilities become available.” [S1](#source-S1)

Its first recommended action is to inventory where cryptography is used. [S2](#source-S2)

## CNSA 2.0 is the part the original left out

The NSA tells NSS owners and operators to prioritize implementation of CNSA 2.0. [S1](#source-S1)

The advisory’s appendix specifies ML-KEM-1024 for key establishment and ML-DSA-87 for digital signatures at all classification levels. [S2](#source-S2)[S2](#source-S2)

For TLS, it says to “Move TLS services to TLS 1.3 with approved crypto profiles.” [S2](#source-S2)

It then adds the detail that matters: “TLS 1.3 selects algorithms differently than TLS 1.2. In particular, the key establishment mechanism must be separately configured.” [S2](#source-S2)

For hybrid key exchange it points implementers to IETF RFC 10024. [S2](#source-S2)

TLS 1.3 is the transport version. The post-quantum property comes from the configured key-exchange and signature profiles, not from the version number alone. [S2](#source-S2)

## What Anthropic actually published

Anthropic published four papers on lattice problems, plus a Lean 4 formalization of their results. [S11](#source-S11)

The results were discovered by an internal research Claude model; the formalization was written by AI models. [S11](#source-S11)

The headline claim is a quantum, quasi-polynomial-time algorithm for certain module-lattice problems, including some versions of Ring- and Module-LWE. [S13](#source-S13)

> “The algorithms are galactic: the bounds on their running times are asymptotic, and the algorithms are not practical for the parameter sets of ML-KEM and ML-DSA.”
>
> — Anthropic, [S12](#source-S12)

The limitations section repeats the point: the algorithms are “asymptotically fast but too slow for inputs of realistic size.” [S12](#source-S12)

The paper says general lattices, LWE, SIS, and the lattice isomorphism problem for general lattices “are not treated.” [S12](#source-S12)

The independent Cryptography Incident Review Group describes the scale as “galactic” and estimates that even 2¹⁰⁰⁰ quantum operations would be far below the attack’s cost for the smallest parameter sets. [S13](#source-S13)[S13](#source-S13)

CIRG’s recommendation is to continue the transition to post-quantum cryptography. [S13](#source-S13)

This is a real result about a long-term assumption. It is not a practical break of the standards as deployed.

## Which standards are in scope

ML-KEM is the module-lattice key-encapsulation mechanism in FIPS 203, published on 13 August 2024. [S7](#source-S7)[S7](#source-S7)

ML-DSA is the module-lattice signature standard in FIPS 204, published the same day. [S8](#source-S8)[S8](#source-S8)

SLH-DSA is the hash-based signature standard in FIPS 205; NIST describes it as a backup in case ML-DSA proves vulnerable. [S9](#source-S9)[S10](#source-S10)

So the original’s phrase “the foundation of the post-quantum encryption standards” is too broad. The affected assumption sits under ML-KEM and ML-DSA, not under the hash-based SLH-DSA.

## “Harvest now, decrypt later” is the older reason to move

NIST defines the attack as “harvest now, decrypt later”: an adversary captures encrypted data now in the hope of decrypting it once a quantum computer is available. [S17](#source-S17)

NIST’s explanation is explicit: even an adversary who cannot crack the encryption today may benefit from holding the ciphertext. [S17](#source-S17)

That is why NIST says organizations should start encrypting with post-quantum techniques as soon as possible. [S17](#source-S17)

This risk does not depend on Anthropic’s papers. It is the reason the migration clock was already running before the AI news.

## The UK’s deadlines are concrete

The NCSC’s response calls the NSA advisory “Today’s advisory” and endorses its direction. [S4](#source-S4)

NCSC CEO Richard Horne says organizations with high-value data should work toward the NCSC’s timelines, “with a particular focus on completing the highest priority actions by 1st January 2031.” [S4](#source-S4)[S4](#source-S4)

The timeline has three checkpoints: by 2028, complete discovery and assessment; by 2031, complete the highest-priority migration; by 2035, complete migration. [S5](#source-S5)[S5](#source-S5)[S5](#source-S5)

The NCSC also recommends PQC profiles for TLS. [S4](#source-S4)

The original’s “stick to its migration deadlines” was directionally right but hid the dates that make the advice actionable.

## The AI-cyberattack data point is real but narrower than it looks

OpenAI’s GPT-6.2 Astra solved the AI Security Institute’s hardest cyber challenge in 5 hours and 18 minutes, at a cost of about $50 in tokens. [S16](#source-S16)

The test took a team of human experts five months to set. [S16](#source-S16)

The model found “original and experimental hacking tactics.” [S16](#source-S16)

But the NCSC said the OpenAI models it tested “did not have the guardrails against cyber-attacks that public models have in place.” [S16](#source-S16)

That caveat matters. A pre-deployment model with cyber guardrails removed is a capability demonstration, not a description of the model the public can use.

Separately, UK AI minister Kanishka Narayan said he personally has two bank accounts and that people “might consider doing that as well.” [S15](#source-S15)

He said it on BBC Radio 4’s Today programme, while also describing UK banks as “some of the best protected institutions globally.” [S15](#source-S15)[S15](#source-S15)

## What to do now, in the NSA’s order

Inventory cryptographic dependencies, including public-key algorithms, digital signatures, and firmware validation. [S2](#source-S2)

Move TLS services to TLS 1.3 with approved profiles, and configure hybrid key exchange per RFC 10024 where needed. [S2](#source-S2)[S2](#source-S2)

Stand up PQC certificate authorities and roots of trust. [S2](#source-S2)

Replace or reconfigure certificates, PKI, and code signing. [S2](#source-S2)

Update software and firmware to enable PQC. [S2](#source-S2)

Treat firmware signatures and hardware roots of trust as urgent, because they may be difficult to update over a device’s lifetime. [S1](#source-S1)

The joint industry statement from Amazon, Anthropic, Apple, Cloudflare, Google, Microsoft, OpenAI, and Oracle supports the government’s guidance. [S14](#source-S14)[S14](#source-S14)

The NSA’s resource hub says all new commercial NSS must support quantum-resistant algorithms by 2027, with legacy systems phased out by 2030. [S3](#source-S3)

The policy basis is Executive Order 14412. [S3](#source-S3)

## The bottom line

The upgraded story is more precise than “AI is the big scare.” A theoretical AI-assisted cryptanalysis result has reduced long-term confidence in structured lattices. The practical reason to migrate now is the quantum harvest threat that predates it.

The independent reviewers’ advice is to continue the transition, prefer the highest security level an application can support, use hybrids, and keep systems agile. [S13](#source-S13)[S13](#source-S13)

That advice is unchanged by the AI papers. If anything, the papers make the case for cryptographic agility stronger.

## What this upgrade changes

10 claims from the original were re-checked against primary sources. Nothing is deleted silently: each row records the original wording, the verdict, and the sourced correction.

| Original wording | Verdict | Sourced correction | Sources |
| --- | --- | --- | --- |
| “Merely a few days ago” [S0](#source-S0) | imprecise | Anthropic announced the four papers on 30 November 2026, two days before the Digital Trends piece. The upgrade gives the date and links the primary artifact. | [S11](#source-S11)[S13](#source-S13) |
| “claiming that its AI models had discovered mathematical weaknesses in lattice-based cryptography, the foundation of the post-quantum encryption standards” [S0](#source-S0) | overbroad | The result is a quantum, quasi-polynomial-time algorithm against certain structured module-lattice problems. It does not improve classical attacks, and the paper says the algorithms are not practical for ML-KEM or ML-DSA. SLH-DSA is hash-based and out of scope. | [S13](#source-S13)[S12](#source-S12)[S9](#source-S9) |
| “experts and the company itself clarified that they do not pose any immediate, real-world threat to today’s security systems.” [S0](#source-S0) | supported, but the original gave no link or quote | Anthropic’s own paper calls the algorithms “galactic” and “not practical” for the standards. CIRG, an independent group, reached the same conclusion and recommended continuing the PQC transition. | [S12](#source-S12)[S13](#source-S13)[S13](#source-S13) |
| “On Wednesday, the National Security Agency released a statement” [S0](#source-S0) | supported, but vague | The artifact is a press release plus a seven-page advisory, “Immediate Actions to Push Toward Post-Quantum” (PP-26-4956). The upgrade names both and links them. | [S1](#source-S1)[S2](#source-S2) |
| “In its official press statement, the NSA says frontier companies recently reported discoveries to the US government” [S0](#source-S0) | imprecise | The NSA’s wording is “Frontier SI companies,” not “frontier companies.” The distinction matters because “SI” is the government’s term for superintelligence, and the sentence describes a disclosure, not a demonstrated break. | [S1](#source-S1)[S6](#source-S6) |
| “suggesting a shift to the latest Transport Layer Security 1.3, or TLS 1.3, protocol” [S0](#source-S0) | incomplete | The advisory does say to move to TLS 1.3, but it adds that TLS 1.3 selects algorithms differently and the key-establishment mechanism must be configured separately. For hybrid key exchange it points to RFC 10024. | [S2](#source-S2)[S2](#source-S2)[S2](#source-S2) |
| “urging organizations with high-value data and critical systems to stick to its migration deadlines” [S0](#source-S0) | vague | The NCSC timeline is 2028 for discovery and assessment, 2031 for highest-priority migration, and 2035 for full migration. Horne specifically highlights 1 January 2031. | [S5](#source-S5)[S5](#source-S5)[S5](#source-S5)[S4](#source-S4) |
| “cracked the most difficult cybersecurity challenge developed by the UK’s AI Security Institute in just over five hours. Notably, it took the institute five months to design and build the test.” [S0](#source-S0) | supported, but materially incomplete | The run took 5 hours and 18 minutes at about $50 in tokens, and the tested model was a pre-deployment version without the cyber guardrails public models have. | [S16](#source-S16)[S16](#source-S16) |
| “the cybersecurity community is divided, and many experts have called these concerns alarmist.” [S0](#source-S0) | unsupported | The original linked no source for this generalization. The upgrade removes it and substitutes the sourced positions: CIRG recommends continuing the transition while flagging the result as a reason to keep assessing structured lattices. | [S13](#source-S13)[S13](#source-S13) |
| “But it seems that government agencies are already preparing for a future where frontier AI technology can be weaponized to target critical infrastructure.” [S0](#source-S0) | interpretation presented as fact | The NSA release cites both “Frontier SI companies” disclosures and existing quantum concerns. CISA’s joint statement says the recent SI advances “do not present an immediate and widespread threat” to cryptography. The upgrade keeps that distinction. | [S1](#source-S1)[S6](#source-S6) |

## Claim ledger

Every factual block above is listed with the exact quote that supports it. The verifier checks each quote against the cached fetch whose SHA-256 is pinned in the source table.

| # | Claim | Evidence | Verbatim excerpt |
| --- | --- | --- | --- |
| 1 | On 2 December 2026, the NSA told owners, operators, and vendors of National Security Systems to “immediately accelerate” the transition to post-quantum cryptography. | `S1.accelerate` | “NSA advises National Security Systems (NSS) owners, operators, and vendors to immediately accelerate the transition to post-quantum cryptography (PQC)” |
| 2 | The same day it published a seven-page cybersecurity advisory, “Immediate Actions to Push Toward Post-Quantum” (PP-26-4956), which names CNSA 2.0 and the specific algorithms to use. | `S2.title` | “Immediate Actions to Push Toward Post-Quantum” |
| 3 | Anthropic’s four papers, released on 30 November 2026, describe a quantum, quasi-polynomial-time algorithm against certain structured module-lattice problems. | `S11.four` `S13.claim` | “Four papers on lattices: a Lean 4 formalization”<br>“Anthropic’s most prominent claim is a quantum, quasi-polynomial-time algorithm for attacking certain module-lattice problems” |
| 4 | The paper itself calls the algorithms “galactic” and says they are “not practical” for the parameter sets of ML-KEM and ML-DSA. | `S12.galactic_abs` | “The algorithms are galactic: the bounds on their running times are asymptotic, and the algorithms are not practical for the parameter sets of ML-KEM and ML-DSA.” |
| 5 | The press release is titled “NSA Advises Immediate Transition to Post-Quantum Cryptography to Protect National Security.” | `S1.title` | “NSA Advises Immediate Transition to Post-Quantum Cryptography to Protect National Security” |
| 6 | Its operative sentence is direct: NSS owners, operators, and vendors should “immediately accelerate” the transition. | `S1.accelerate` | “NSA advises National Security Systems (NSS) owners, operators, and vendors to immediately accelerate the transition to post-quantum cryptography (PQC)” |
| 7 | The advisory is “Immediate Actions to Push Toward Post-Quantum,” PP-26-4956, version 1.0, dated December 2026. | `S2.title` | “Immediate Actions to Push Toward Post-Quantum” |
| 8 | The NSA attributes the new concern to “Frontier SI companies” that “have engaged with the U.S. government to responsibly disclose recent discoveries that impact the security of some cryptographic systems currently in use.” | `S1.frontier` | “Frontier SI companies have engaged with the U.S. government to responsibly disclose recent discoveries that impact the security of some cryptographic systems currently in use.” |
| 9 | “SI” is the government’s shorthand for superintelligence; the CISA joint statement uses the phrase “Super Intelligence (SI).” | `S6.si` | “Recent advancements in Super Intelligence (SI)” |
| 10 | The release repeats the older warning: “Adversaries are already collecting encrypted information to decrypt once the capabilities become available.” | `S1.harvest` | “Adversaries are already collecting encrypted information to decrypt once the capabilities become available.” |
| 11 | Its first recommended action is to inventory where cryptography is used. | `S2.inventory` | “Inventory where cryptography is currently used” |
| 12 | The NSA tells NSS owners and operators to prioritize implementation of CNSA 2.0. | `S1.cnsa` | “NSS owners and operators must prioritize implementation of Commercial National Security Algorithm Suite 2.0 (CNSA 2.0)” |
| 13 | The advisory’s appendix specifies ML-KEM-1024 for key establishment and ML-DSA-87 for digital signatures at all classification levels. | `S2.mlkem` `S2.mldsa` | “ML-KEM-1024 for all classification levels.”<br>“ML-DSA-87 for all classification levels.” |
| 14 | For TLS, it says to “Move TLS services to TLS 1.3 with approved crypto profiles.” | `S2.tls` | “Move TLS services to TLS 1.3 with approved crypto profiles” |
| 15 | It then adds the detail that matters: “TLS 1.3 selects algorithms differently than TLS 1.2. In particular, the key establishment mechanism must be separately configured.” | `S2.tlsnote` | “Note that TLS 1.3 selects algorithms differently than TLS 1.2. In particular, the key establishment mechanism must be separately configured.” |
| 16 | For hybrid key exchange it points implementers to IETF RFC 10024. | `S2.rfc10024` | “If needing a hybrid key exchange, configure according to IETF RFC 10024 specifications.” |
| 17 | Anthropic published four papers on lattice problems, plus a Lean 4 formalization of their results. | `S11.four` | “Four papers on lattices: a Lean 4 formalization” |
| 18 | The results were discovered by an internal research Claude model; the formalization was written by AI models. | `S11.discovered` | “The results were discovered by an internal research Claude model. The formalization was written by AI models.” |
| 19 | The headline claim is a quantum, quasi-polynomial-time algorithm for certain module-lattice problems, including some versions of Ring- and Module-LWE. | `S13.claim` | “Anthropic’s most prominent claim is a quantum, quasi-polynomial-time algorithm for attacking certain module-lattice problems” |
| 20 | The algorithms are galactic: the bounds on their running times are asymptotic, and the algorithms are not practical for the parameter sets of ML-KEM and ML-DSA. | `S12.galactic_abs` | “The algorithms are galactic: the bounds on their running times are asymptotic, and the algorithms are not practical for the parameter sets of ML-KEM and ML-DSA.” |
| 21 | The limitations section repeats the point: the algorithms are “asymptotically fast but too slow for inputs of realistic size.” | `S12.galactic_lim` | “The algorithms are galactic, that is, asymptotically fast but too slow for inputs of realistic size; in particular, they are not practical for the parameter sets of cryptographic standards.” |
| 22 | The paper says general lattices, LWE, SIS, and the lattice isomorphism problem for general lattices “are not treated.” | `S12.nottreated` | “Decoding and sampling in general lattices, LWE, SIS and the lattice isomorphism problem for general lattices are not treated.” |
| 23 | The independent Cryptography Incident Review Group describes the scale as “galactic” and estimates that even 2¹⁰⁰⁰ quantum operations would be far below the attack’s cost for the smallest parameter sets. | `S13.galactic` `S13.twothousand` | “Those earlier attacks are already far beyond practical reach, and the scale of the new attack is galactic.”<br>“even (say) 2 1000 quantum operations would be far below its cost for the smallest parameter sets” |
| 24 | CIRG’s recommendation is to continue the transition to post-quantum cryptography. | `S13.continue` | “We recommend continuing the transition to post-quantum cryptography.” |
| 25 | ML-KEM is the module-lattice key-encapsulation mechanism in FIPS 203, published on 13 August 2024. | `S7.mlkem` `S7.date` | “This standard specifies a key-encapsulation mechanism called ML-KEM.”<br>“August 13, 2024” |
| 26 | ML-DSA is the module-lattice signature standard in FIPS 204, published the same day. | `S8.mldsa` `S8.date` | “This standard specifies ML-DSA”<br>“August 13, 2024” |
| 27 | SLH-DSA is the hash-based signature standard in FIPS 205; NIST describes it as a backup in case ML-DSA proves vulnerable. | `S9.slhdsa` `S10.backup` | “This standard specifies the stateless hash-based digital signature algorithm (SLH-DSA).”<br>“The standard is based on a different math approach than ML-DSA, and it is intended as a backup method in case ML-DSA proves vulnerable.” |
| 28 | NIST defines the attack as “harvest now, decrypt later”: an adversary captures encrypted data now in the hope of decrypting it once a quantum computer is available. | `S17.hndl` | “This idea is sometimes expressed as “harvest now, decrypt later” — and it’s one of the reasons computers need to start encrypting data with post-quantum techniques as soon as possible.” |
| 29 | NIST’s explanation is explicit: even an adversary who cannot crack the encryption today may benefit from holding the ciphertext. | `S17.capture` | “Even if an adversary can’t crack the encryption that protects our secrets at the moment, it could still be beneficial to capture encrypted data and hold onto it” |
| 30 | That is why NIST says organizations should start encrypting with post-quantum techniques as soon as possible. | `S17.hndl` | “This idea is sometimes expressed as “harvest now, decrypt later” — and it’s one of the reasons computers need to start encrypting data with post-quantum techniques as soon as possible.” |
| 31 | The NCSC’s response calls the NSA advisory “Today’s advisory” and endorses its direction. | `S4.today` | “Today's advisory” |
| 32 | NCSC CEO Richard Horne says organizations with high-value data should work toward the NCSC’s timelines, “with a particular focus on completing the highest priority actions by 1st January 2031.” | `S4.horne` `S4.deadline` | “Richard Horne, NCSC CEO, said:”<br>“with a particular focus on completing the highest priority actions by 1st January 2031.” |
| 33 | The timeline has three checkpoints: by 2028, complete discovery and assessment; by 2031, complete the highest-priority migration; by 2035, complete migration. | `S5.y2028` `S5.y2031` `S5.y2035` | “Complete the discovery and assessment phase.”<br>“Complete your highest priority migration activities to protect your most critical assets.”<br>“Complete your migration to PQC” |
| 34 | The NCSC also recommends PQC profiles for TLS. | `S4.tlsprofiles` | “adopting the NCSC’s recommendation PQC profiles for Transport Layer Security (TLS)” |
| 35 | OpenAI’s GPT-6.2 Astra solved the AI Security Institute’s hardest cyber challenge in 5 hours and 18 minutes, at a cost of about $50 in tokens. | `S16.fivehours` | “cracked it in 5 hours and 18 minutes at a cost of just $50 (£38) in AI tokens” |
| 36 | The test took a team of human experts five months to set. | `S16.fivemonths` | “took a team of human experts five months to set” |
| 37 | The model found “original and experimental hacking tactics.” | `S16.tactics` | “GPT-6.2 Astra solved the problem by coming up with original and experimental hacking tactics” |
| 38 | But the NCSC said the OpenAI models it tested “did not have the guardrails against cyber-attacks that public models have in place.” | `S16.guardrails` | “the OpenAI models it tested did not have the guardrails against cyber-attacks that public models have in place” |
| 39 | Separately, UK AI minister Kanishka Narayan said he personally has two bank accounts and that people “might consider doing that as well.” | `S15.narayan` | “Kanishka Narayan, the UK AI minister, said: “I personally do have two bank accounts, and to add a bit of resilience I think people might consider doing that as well.”” |
| 40 | He said it on BBC Radio 4’s Today programme, while also describing UK banks as “some of the best protected institutions globally.” | `S15.bbc` `S15.protected` | “He told BBC Radio 4’s Today programme”<br>“banks in this country are some of the best protected institutions globally” |
| 41 | Inventory cryptographic dependencies, including public-key algorithms, digital signatures, and firmware validation. | `S2.inventory` | “Inventory where cryptography is currently used” |
| 42 | Move TLS services to TLS 1.3 with approved profiles, and configure hybrid key exchange per RFC 10024 where needed. | `S2.tls` `S2.rfc10024` | “Move TLS services to TLS 1.3 with approved crypto profiles”<br>“If needing a hybrid key exchange, configure according to IETF RFC 10024 specifications.” |
| 43 | Stand up PQC certificate authorities and roots of trust. | `S2.ca` | “Stand up PQC Certificate Authorities and roots of trust” |
| 44 | Replace or reconfigure certificates, PKI, and code signing. | `S2.certs` | “Replace or reconfigure certificates, PKI, and code signing” |
| 45 | Update software and firmware to enable PQC. | `S2.update` | “Update and upgrade software and firmware to enable PQC” |
| 46 | Treat firmware signatures and hardware roots of trust as urgent, because they may be difficult to update over a device’s lifetime. | `S1.firmware` | “Firmware signatures and hardware roots of trust present additional challenges because their cryptographic algorithms may be difficult to update throughout a device’s operational lifetime.” |
| 47 | The joint industry statement from Amazon, Anthropic, Apple, Cloudflare, Google, Microsoft, OpenAI, and Oracle supports the government’s guidance. | `S14.signers` `S14.support` | “A joint statement from Amazon, Anthropic, Apple, Cloudflare, Google, Microsoft, OpenAI, and Oracle”<br>“We strongly support the guidance issued by the U.S. government” |
| 48 | The NSA’s resource hub says all new commercial NSS must support quantum-resistant algorithms by 2027, with legacy systems phased out by 2030. | `S3.dates` | “NSA requires that all new commercial NSS support quantum-resistant algorithms by 2027, with legacy systems to be phased out by 2030.” |
| 49 | The policy basis is Executive Order 14412. | `S3.eo` | “Executive Order 14412” |
| 50 | The independent reviewers’ advice is to continue the transition, prefer the highest security level an application can support, use hybrids, and keep systems agile. | `S13.continue` `S13.hybrids` | “We recommend continuing the transition to post-quantum cryptography.”<br>“We recommend that those adopting the current NIST standards choose the highest security level each application can support. We also encourage hybrids that combine schemes based on different mathematical foundations, and we recommend designing agile systems so that individual schemes can be replaced quickly if the need arises.” |

## Sources

| ID | Publisher | Title | Published | Cache SHA-256 | Quotes |
| --- | --- | --- | --- | --- | --- |
| `S0` | Digital Trends | [NSA wants an urgent move to post-quantum encryption, and it seems AI is the big scare](https://www.digitaltrends.com/computing/nsa-calls-for-quantum-resistant-encryption/) | 2026-12-02 | `2e72c5cd265802fc` | 8 |
| `S1` | National Security Agency | [NSA Advises Immediate Transition to Post-Quantum Cryptography to Protect National Security](https://www.nsa.gov/Press-Room/Press-Releases-Statements/Press-Release-View/Article/4662430/nsa-advises-immediate-transition-to-post-quantum-cryptography-to-protect-nation/) | 2026-12-02 | `05d8a89576459652` | 6 |
| `S2` | National Security Agency | [Immediate Actions to Push Toward Post-Quantum (PP-26-4956)](https://media.defense.gov/2026/Dec/01/2004039413/-1/-1/0/CSA_Immediate_Actions_Push_Toward_PQC.PDF) | 2026-12-02 | `84ac6259d19ae6a8` | 10 |
| `S3` | National Security Agency | [Post-Quantum Cryptography Resource Hub](https://www.nsa.gov/Cybersecurity/Post-Quantum-Cryptography-Resource-Hub/) | 2026-10-13 | `5364fc0b0c10f12a` | 2 |
| `S4` | National Cyber Security Centre | [NCSC advises urgent action on migration to post-quantum cryptography](https://www.ncsc.gov.uk/news/ncsc-advises-urgent-action-on-migration-to-post-quantum-cryptography) | 2026-12-02 | `63400d0e77a3cf4e` | 4 |
| `S5` | National Cyber Security Centre | [Timelines for migration to post-quantum cryptography](https://www.ncsc.gov.uk/guidance/pqc-migration-timelines) | 2025-03-20 | `f5b25aa08d9a974c` | 4 |
| `S6` | CISA | [Joint Statement on Recent Advances in Cryptographic and Cybersecurity Capabilities](https://www.cisa.gov/news-events/news/joint-statement-recent-advances-cryptographic-and-cybersecurity-capabilities) | 2026-12-02 | `66b8dc13eaa9b1c4` | 3 |
| `S7` | NIST | [FIPS 203: Module-Lattice-Based Key-Encapsulation Mechanism Standard](https://csrc.nist.gov/pubs/fips/203/final) | 2024-08-13 | `fbf830e8029230ba` | 2 |
| `S8` | NIST | [FIPS 204: Module-Lattice-Based Digital Signature Standard](https://csrc.nist.gov/pubs/fips/204/final) | 2024-08-13 | `aa4537e06436ee54` | 2 |
| `S9` | NIST | [FIPS 205: Stateless Hash-Based Digital Signature Standard](https://csrc.nist.gov/pubs/fips/205/final) | 2024-08-13 | `f46caa802f210030` | 2 |
| `S10` | NIST | [NIST releases first 3 finalized post-quantum encryption standards](https://www.nist.gov/news-events/news/2024/08/nist-releases-first-3-finalized-post-quantum-encryption-standards) | 2024-08-13 | `377e8a2ac378bee7` | 2 |
| `S11` | Anthropic | [Four papers on lattices: a Lean 4 formalization](https://github.com/anthropics/formal-math/tree/main/lattices) | 2026-11-30 | `a29a41a7a4c9a6ef` | 3 |
| `S12` | Anthropic | [Galactic quasi-polynomial quantum algorithms for integral and module lattices](https://github.com/anthropics/formal-math/blob/main/lattices/papers/01-quasi-polynomial-quantum-algorithms.pdf) | 2026-11-30 | `d41168d992769ce8` | 3 |
| `S13` | Cryptography Incident Review Group | [Initial Assessment of Anthropic’s Findings on Lattice Cryptography](https://cirg.org/statements/1/) | 2026-11-30 | `ec9d7d14d2ee6156` | 5 |
| `S14` | Anthropic, Amazon, Apple, Cloudflare, Google, Microsoft, OpenAI, Oracle | [Joint statement on transition to post-quantum cryptography](https://www.anthropic.com/news/joint-statement-post-quantum-cryptography) | 2026-12-02 | `6f01aaab997d903b` | 2 |
| `S15` | The Guardian | [Britons should open two bank accounts in case of AI cyber-attacks, says minister](https://www.theguardian.com/money/2026/dec/02/britons-open-two-bank-accounts-ai-cyber-attacks) | 2026-12-02 | `2d0028d46b3f36dd` | 3 |
| `S16` | The Guardian | [OpenAI frontier model cracks UK’s most sophisticated cyber-test in five hours](https://www.theguardian.com/technology/2026/dec/01/openai-frontier-model-cracks-uk-most-sophisticated-cyber-test-five-hours) | 2026-12-01 | `7e039a0d040e901e` | 4 |
| `S17` | NIST | [What Is Post-Quantum Cryptography?](https://www.nist.gov/cybersecurity-and-privacy/what-post-quantum-cryptography) | 2026 | `28555b25cd02f51e` | 3 |

Caches are offline snapshots or clearly labelled excerpts of the fetched page, stored under `tools/article/cache/`. The pinned SHA-256 is over the cache file, not over the live page, so a server-side rewrite cannot silently change what this article is checked against.

The verifier is `tools/article/verify-upgrade.mjs`. It refuses a numeric or dated factual sentence without a citation, a citation without a resolvable anchor, a quote that is not verbatim in its cache, a source that is never cited, or a rendered page that differs from this record.
