1. Which dtSearch version and index configuration define the supported syntax contract?
dtSearch 2026.01


2. Is disconnection from all search indexes and repositories a permanent product boundary or a boundary for this version only?
Permanent boundary. At this time, we do not know all of the risks that an application brings to data involved in a legal proceeding. 
To play it safe, the application is separated from any data source. 


3. What AWS primary region and permitted user geographies satisfy client and regulatory requirements?
us-east-1 should be the primary region. For now, the application should be made available only in the US.


4. May any real legal documents be processed, and which model providers, models, regions, and retention modes are approved?
No real legal documents will be processed.


5. Will identity use Cognito-native users, enterprise federation, or both, and which roles require MFA?
For now, it will be Cognito-native users with no MFA. 


6. Who are the designated expert reviewers, and what constitutes a minor versus major edit in pilot scoring?
The application should create a role for a designated expert reviewer who will score various responses. As the administrator, 
I would have the ability to grant that role to someone. We may need more clarification. 


7. Are the proposed 24-hour file, 90-day session, 365-day audit-log, and 35-day backup retention periods acceptable?
Yes. 

8. What pilot concurrency, monthly model budget, and per-user quota should capacity and load tests use?
I need estimates before I answer this question. Does it have to be answered now?

9. Should the first release add a collaborator permission that can edit and run the agent, or limit named sharing to required read-only viewer access?
Expound on the collaborator role. 

10. Should public sessions remain unlisted/noindex and available only by URL, as proposed, or should a later release support discoverable/indexable public sessions?
Public sessions should publicly list sessions by usernames. 


11. Must sharing be limited to users in the owner's tenant, or can owners invite authenticated users from another approved tenant?
Owners can invite authenticated users from another approved tenant

12. What content-reporting, takedown, and incident-response workflow is required for public sessions?
I need clarification of this including examples.


13. Should private Node.js-to-FastAPI routing use ECS service discovery/service connectivity or an internal load balancer, based on the selected AWS region and operational standards?
Yes.



14. Which developer host platforms and CPU architectures must the Docker Compose environment officially support?
The Docker container for the application will be hosted locally on this platform prior to deployment. For deployment, the container will be hosted on AWS.