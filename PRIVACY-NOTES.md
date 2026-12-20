# Privacy notes

LeadPilot MVP stores lead records in the current browser profile using localStorage. It does not sync to a server. Anyone with access to the same browser profile may be able to view the records.

Until a production backend is implemented:
- Use fictional or synthetic lead records only.
- Do not import real names, phone numbers, email addresses, or deal notes.
- Do not share a browser profile as a team workspace.
- Export data before clearing browser storage.
- Do not assume encryption, access controls, backups, retention enforcement, or regulatory compliance.

Before handling real customer data, implement and review authentication, tenant isolation, least-privilege access, encryption in transit and at rest, export/deletion controls, audit logging, retention rules, vendor review, and jurisdiction-appropriate privacy notices and data-processing terms.