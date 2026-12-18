## 17. Decisions Required Before Terraform Implementation

The following choices do not block this planning document but must be confirmed before infrastructure code is written:

### 17.1 AWS account and domain preference

This decision identifies **where the AWS resources will be created** and **what web address testers will use**. An AWS account is the billing, permissions, quota, and security boundary that contains the application resources. It is not the same thing as an application administrator account or tester username.

#### AWS account options

**Option B — Existing AWS account**

Deploy the pilot into an account that already contains other resources.

**NOTE**: See .env file for AWS account information.

#### Domain options

**Option B — Custom domain or subdomain**

I have a Route 53 hosted domain: `https://hancock-ai-engineering.com`.

**NOTE**: The account has two records, NS and SOA. Let me know if you need any further action on my part.



#### Information needed from the operator

- Dedicated or existing AWS account
**NOTE**: An existing AWS account

- AWS account ID and approved deployment role name after the account is selected
**NOTE**: See .env for ID 

- CloudFront hostname or custom domain
**NOTE**: Custom domain. The custom domain name is: hancock-ai-engineering.com 

- If custom: the exact domain/subdomain and who controls its DNS
**NOTE**: Domain is controlled by hancockjohnk@johnkhancockai.net

- Email address that should receive AWS budget and operational alerts
**NOTE**: hancockjohnk@johnkhancockai.net

### 17.2 Model-provider choice

This decision identifies **which AI service will interpret users' natural-language requests, analyze PDFs, and perform the independent review**. Hosting the application on AWS does not automatically select or pay for an AI model. Model inference is a separate service with separate availability, privacy, latency, and token charges.


#### Option B — Amazon Bedrock (recommended live-provider target)

The application calls approved models through Amazon Bedrock in `us-east-1`.
**NOTE**: Use Option B


### 17.3 Data-persistence preference

This decision identifies **what should happen to user accounts, sessions, timer records, token/usage reports, uploaded files, and database history when the charge-bearing runtime is taken down**.

`terraform destroy` removes resources; it is not the same as temporarily turning off a computer. Without a retention plan, destroying RDS permanently removes the active database. Conversely, retaining an RDS instance or snapshot continues to incur some charges.

**NOTE**: All resources and user accounts, sessions, timer records, token/usage reports, uploaded files, and database history should be destroyed when the charge-bearing runtime is taken down. This is a pilot demonstration. No need to retain data. 


#### Data categories

The decision may differ by data type:

- **Terraform state:** must always persist until all managed resources are deliberately removed.
- **Cognito identities:** usernames, email addresses, groups, and sign-in status.
- **Application database:** user mappings, sessions, messages, generated proposals, timers, usage, token records, and administrative audit history.
- **Raw PDF uploads:** temporary synthetic documents, normally deleted within 24 hours.
- **Container/frontend artifacts:** ECR images and deployable React assets.
- **Logs and exports:** operational logs, audit records, and administrator-downloaded reports.

#### Option A — Fully disposable test data

Destroy the runtime database and application data after each testing window. Keep only Terraform state and the minimum deployment artifacts.

Advantages:

- Lowest storage and privacy exposure
- Simplest final cleanup
- Every deployment validates a clean installation

Consequences:

- Test sessions, token/usage history, timer records, and in-app feedback are lost.
- Testers may need fresh application mappings and may perceive each deployment as a new environment.
- Issues cannot be investigated from deleted application records unless sanitized exports were taken first.
- Cognito identities can persist separately, but the application must recreate their PostgreSQL mapping safely on the next sign-in.

Best for early infrastructure testing when no user-created data needs to survive.

**NOTE**: Terraform resources should be created with a role for the appadmin who will have full domain over all aspeccts of the application. The password for the appadmin should be prompted to the user when creating the resources.