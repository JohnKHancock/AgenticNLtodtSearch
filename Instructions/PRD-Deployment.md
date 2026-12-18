# Product Requirements Document: AWS Pilot Deployment

**Status:** Implemented deployment package; pending first AWS pilot deployment
**Environment:** Controlled external testing pilot  
**Region:** `us-east-1`  
**Infrastructure tool:** Terraform  
**Implementation status:** Deployable Terraform, operator scripts, and AWS application-profile changes are in `infrastructure/` and `local-app/`. No AWS resources have been created by this implementation step.

## 1. Purpose

Deploy NLtodtSearch to AWS so invited testers can use the application over HTTPS while keeping infrastructure and model charges bounded. The deployment must be repeatable, auditable, and removable when testing is not active.

The operator will collect a tester's email address, choose a username, create the account with a temporary password, and communicate the credentials to that tester. Public self-registration will be disabled.

## 2. Recommended Decision

Use a cost-optimized AWS pilot architecture based on:

- React static assets in a private Amazon S3 bucket behind Amazon CloudFront
- Node.js API and Python/FastAPI agent service as separate Amazon ECS services using AWS Fargate
- A public Application Load Balancer that accepts API traffic only from the approved CloudFront path
- Amazon RDS for PostgreSQL, Single-AZ and minimally sized for the pilot
- Amazon Cognito user pools with administrator-created accounts and forced password changes
- Amazon ECR for container images
- AWS Secrets Manager for application and model-provider secrets
- Amazon CloudWatch for short-retention logs and alarms
- AWS Budgets and application-level token/request limits
- Terraform split into a persistent foundation stack and a disposable runtime stack

This is a supervised pilot configuration, not the final production high-availability design. Production must add private application subnets, stronger egress controls, Multi-AZ database resilience, longer retention, formal disaster recovery, and the remaining production controls from the main PRD.

## 3. Goals

- Deploy the validated application from source using repeatable Terraform and build scripts.
- Allow only administrator-created testers to sign in.
- Give each tester an individual username and temporary password.
- Require the tester to choose a permanent password at first sign-in.
- Preserve the React, Node.js, FastAPI, and PostgreSQL service boundaries.
- Keep the FastAPI service and RDS database inaccessible from the public internet.
- Minimize idle charges and make the charge-bearing runtime easy to destroy.
- Preserve only the state, identities, images, and backups deliberately selected for retention.
- Prevent a Terraform teardown from accidentally deleting remote state or unrelated AWS resources.
- Establish budgets, quotas, log retention, and an automatic safety shutdown.

## 4. Non-goals

- A public production launch
- Open self-service registration
- Enterprise SSO or federation
- Multi-region deployment or cross-region inference
- Multi-AZ production availability
- Zero-downtime deployment while the environment is being destroyed or recreated
- Permanent retention of uploaded PDFs
- Automated billing or chargeback to users
- Refactoring the application into Lambda functions for the first pilot

## 5. Important Application Readiness Gaps

Terraform alone cannot safely deploy the current local application for external testing. The following application changes must be completed before AWS access is given to testers.

### 5.1 Replace local registration with Cognito

The current local application stores password hashes and permits account registration. The AWS pilot must instead:

- Create an Amazon Cognito user pool with self-registration disabled.
- Remove or hide the public **Create account** flow in the AWS build.
- Add Cognito sign-in and the `NEW_PASSWORD_REQUIRED` first-sign-in flow to React.
- Validate Cognito access or ID tokens in Node.js.
- Map the Cognito subject identifier to the application's PostgreSQL user record.
- Map Cognito groups or approved claims to the application roles `admin`, `expert`, and `user`.
- Keep all authorization decisions in Node.js; Cognito authentication does not replace tenant and record authorization.
- Revoke access by disabling the Cognito user and invalidating application sessions/tokens.

AWS documents that administrator-created users can receive temporary passwords, enter `FORCE_CHANGE_PASSWORD`, and must set a new password during first sign-in. Self-service sign-up can be disabled so only administrators can create profiles: [Creating user accounts as administrator](https://docs.aws.amazon.com/cognito/latest/developerguide/how-to-create-user-accounts.html) and [Configuring policies for user creation](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-admin-create-user-policy.html).

### 5.2 Add an administrator provisioning workflow

Provide a local operator script such as `scripts/aws-create-user.ps1` that:

1. Prompts for email address, username, and application role.
2. Validates the username and email locally.
3. Generates a high-entropy temporary password or accepts one without printing it into logs.
4. Calls Cognito `AdminCreateUser` with self-registration disabled.
5. Uses `MessageAction=SUPPRESS` when the operator intends to communicate credentials manually, or uses the approved Cognito invitation template when email delivery is enabled.
6. Places ordinary testers in the `users` group and never grants `admins` by default.
7. Outputs only the information the operator needs and never writes the temporary password to Terraform state, CloudWatch, shell history, or source files.
8. Records an auditable account-creation event without recording the password.

The administrator account must also be an individual Cognito identity. Shared administrator credentials are prohibited.

### 5.3 Move production uploads out of PostgreSQL

The local release stores PDF bytes in PostgreSQL. Before external testing, the preferred design is:

- Store encrypted PDF objects in a private S3 upload bucket.
- Store only object identifiers, file metadata, ownership, hash, and processing state in PostgreSQL.
- Use short-lived, authorized upload/download operations through Node.js or presigned URLs with strict content-length and content-type conditions.
- Allow FastAPI to read only the specific object authorized for the current agent run.
- Delete raw uploads within 24 hours, or sooner when the session ends.
- Preserve the synthetic-only document restriction and uploader attestation.

If this change is deferred for a very small pilot, the exception must be documented, database storage must be capped, uploads must remain synthetic-only, and the pilot must be treated as temporary.

### 5.4 Production database bootstrap

The local SQL contains local-only database credentials. The AWS deployment must:

- Generate database credentials outside source control.
- Store the RDS master credential and separate API/agent credentials in Secrets Manager.
- Run a one-time bootstrap or migration task that creates least-privilege database roles without embedding passwords in an image or Terraform state.
- Rotate credentials through an approved process.
- Run migrations before the new application revision receives traffic.

### 5.5 Choose and approve the model path

Use one of these explicit profiles:

- **Recommended:** Amazon Bedrock models in `us-east-1`, after the existing evaluation suite confirms quality and independent-review behavior.
- **Temporary pilot exception:** the existing Anthropic/OpenAI APIs, with keys in Secrets Manager and controlled outbound HTTPS, only after privacy, retention, region, and contractual approval.
- **Infrastructure-only test:** deterministic mode, which validates hosting without consuming model credits but does not represent the full live experience.

The provider profile must be a Terraform variable or deployment configuration, but provider credentials must not be Terraform variables.

## 6. AWS Architecture

```text
Invited tester
      |
      v
Route 53 / CloudFront domain + ACM TLS
      |
      v
CloudFront + optional AWS WAF
  |                         |
  |                         `-- /api/* --> Application Load Balancer
  v                                            |
Private S3 frontend bucket                    v
                                      Node.js ECS/Fargate service
                                         |       |        |
                                         |       |        `-- Cognito
                                         |       `----------- RDS PostgreSQL
                                         v
                                FastAPI ECS/Fargate service
                                    |             |
                                    |             `-- private S3 upload objects
                                    `-- Bedrock or approved model APIs

ECR --> immutable Node.js and FastAPI images
Secrets Manager --> database and provider credentials
CloudWatch / CloudTrail --> sanitized logs, metrics, alarms, audit
AWS Budgets --> cost alerts and optional protective actions
```

### 6.1 Frontend and edge

- Build React as static production assets.
- Store assets in a private S3 bucket with public access blocked.
- Use CloudFront Origin Access Control for S3.
- Route `/api/*` to the Node.js load-balancer origin and all other paths to the SPA.
- Disable caching for authenticated API responses.
- Apply security headers and SPA fallback behavior.
- Use the CloudFront hostname for the first pilot unless a custom domain is already available.
- Add Route 53 and ACM only when a custom domain is required.
- Make AWS WAF a pilot variable. Enable it before untrusted public-link testing or broader invitations.

### 6.2 ECS services

- Use one ECS cluster with separate Node.js and FastAPI services.
- Start with one task for each service while the environment is active.
- Set conservative autoscaling maxima, initially two Node.js tasks and two agent tasks.
- Use rolling deployments with health checks and automatic rollback.
- Use immutable ECR image digests rather than mutable tags in task definitions.
- Run containers as non-root with read-only root filesystems where compatible.
- Give Node.js and FastAPI separate task roles and secrets.
- Use ECS Service Connect or private VPC addressing for Node.js-to-FastAPI traffic.
- Do not create a public load-balancer route to FastAPI.

Initial sizing to validate under load testing:

| Service | Initial task size | Notes |
|---|---:|---|
| Node.js API | 0.5 vCPU / 1 GB | Increase only after measured CPU, memory, and latency data |
| FastAPI agent | 1 vCPU / 2–4 GB | OCR and PDF rendering determine the required memory |

Fargate is usage-based and bills requested vCPU, memory, and storage while tasks run. Current rates must be calculated immediately before deployment using the [AWS Fargate pricing page](https://aws.amazon.com/fargate/pricing/) and AWS Pricing Calculator.

### 6.3 Cost-optimized pilot networking

The pilot may avoid a continuously billed NAT Gateway by running Fargate tasks in public subnets with public IP addresses for outbound access, while using security groups to prohibit direct inbound access:

- Node.js inbound: only from the Application Load Balancer security group on its container port.
- FastAPI inbound: only from the Node.js task security group or Service Connect path.
- No application task permits arbitrary inbound internet traffic.
- RDS remains in private database subnets with no public accessibility.
- Outbound access is limited to required HTTPS endpoints where practical.

AWS documents that Fargate tasks in public subnets require assigned public IP addresses for direct internet communication and image pulls: [Connect Amazon ECS applications to the internet](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/networking-outbound.html).

This is a cost-optimized pilot exception to the main PRD's no-public-IP production requirement. Before production, move tasks into private subnets and implement approved NAT or VPC-endpoint egress.

### 6.4 Database

- Use RDS PostgreSQL in `us-east-1`.
- Begin with a small burstable Graviton instance such as `db.t4g.micro`, if supported by the selected PostgreSQL version and measured workload; otherwise use the smallest approved equivalent.
- Use Single-AZ for the supervised pilot only.
- Start with approximately 20 GB of encrypted General Purpose SSD storage and enable storage autoscaling with a conservative maximum.
- Use deletion protection in persistent/production profiles; allow controlled deletion in the disposable pilot profile only after backup confirmation.
- Keep automated backups for 7 days during the pilot and use a final snapshot before runtime destruction when data must be retained.
- Upgrade to Multi-AZ and the main PRD's 35-day backup policy before production.

RDS compute is billed while the instance runs. A stopped instance still incurs storage and backup charges and automatically restarts after seven consecutive stopped days, so stopping is a short-term pause mechanism rather than a permanent teardown: [Stopping an Amazon RDS DB instance temporarily](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_StopInstance.html).

### 6.5 Identity

- Cognito self-registration: disabled.
- Username sign-in: enabled.
- Email: required and stored as a verified administrator-supplied attribute under the approved process.
- Temporary password lifetime: configurable, recommended 7 days for the pilot.
- First sign-in: require password change.
- Groups: `admins`, `experts`, and `users`.
- MFA: strongly recommended for administrators; optional for ordinary pilot users only if the current PRD's compensating controls are accepted.
- Account recovery: disabled until the approved recovery workflow is implemented.
- Tester offboarding: disable the Cognito identity immediately, revoke tokens, and mark the PostgreSQL user inactive.

### 6.6 Secrets

- Store database and model credentials in Secrets Manager.
- Do not place secret values in `.tfvars`, Terraform outputs, task-definition plaintext, ECR images, source files, or CI logs.
- Terraform should manage secret containers and IAM permissions, not the secret plaintext where avoidable.
- Load secrets at task startup through ECS secret references.
- Use KMS encryption and tightly scoped task roles.

### 6.7 Logs and monitoring

- CloudWatch log groups for Node.js, FastAPI, ALB access, and deployment/migration tasks.
- Pilot log retention: 7 or 14 days, configurable.
- Never log prompts, document text, generated queries classified as private, passwords, tokens, or provider keys.
- Alarms for 5xx responses, unhealthy tasks, authentication failures, RDS storage/CPU/connections, model-provider failures, and repeated deployment failures.
- CloudTrail remains enabled for AWS control-plane actions.
- Use correlation IDs across CloudFront/ALB, Node.js, FastAPI, and agent runs.

## 7. Terraform Organization

Use separate Terraform root configurations and state files.

```text
infrastructure/
  terraform/
    bootstrap/                 # Remote state bucket and deployment role
    foundation/                # Persistent, low-idle-cost resources
    runtime/                   # Disposable charge-bearing environment
    modules/
      budget/
      cognito/
      ecr/
      network/
      database/
      ecs-service/
      edge/
      observability/
    environments/
      pilot/
        backend.hcl.example
        pilot.tfvars.example
  scripts/
    aws-bootstrap.ps1
    aws-build-and-push.ps1
    aws-up.ps1
    aws-down.ps1
    aws-create-user.ps1
    aws-disable-user.ps1
    aws-smoke-test.ps1
```

### 7.1 Bootstrap stack

Created once and not destroyed during routine testing:

- Versioned, encrypted S3 bucket for Terraform state
- S3 state locking with `use_lockfile = true`
- Least-privilege Terraform deployment role
- Optional KMS key for state

HashiCorp recommends S3 bucket versioning for state recovery and supports S3 lockfiles; DynamoDB-based locking is deprecated: [Terraform S3 backend](https://developer.hashicorp.com/terraform/language/backend/s3).

### 7.2 Persistent foundation stack

Retained between test windows because its idle cost is low or recreation would be disruptive:

- Cognito user pool, app client, groups, and invitation configuration
- ECR repositories and lifecycle policies
- Route 53 zone and ACM certificate, if used
- Backup bucket or retained database snapshots
- Budget and billing-alert configuration
- Optional frontend artifact bucket and maintenance page

### 7.3 Disposable runtime stack

Destroyed when the application will not be used:

- VPC, subnets, route tables, and runtime security groups
- Application Load Balancer
- ECS cluster/services/task definitions and service discovery
- RDS instance and database subnet group
- Runtime upload bucket after lifecycle/backup checks
- CloudFront runtime origin/behavior, WAF association, and runtime log groups as designed

Keeping state, Cognito, ECR, and backups outside this stack prevents `terraform destroy` from removing user identities or making redeployment impossible.

### 7.4 Terraform engineering rules

- Pin Terraform and AWS provider versions.
- Commit `.terraform.lock.hcl`.
- Never commit `.terraform/`, state files, plan files containing secrets, or real `.tfvars` files.
- Use examples for non-secret variable files.
- Tag every resource with project, environment, owner, expiration, and cost-center tags.
- Use `prevent_destroy` for remote state and other protected foundation resources.
- Produce and review a saved plan before apply or destroy.
- Do not use broad `-target` operations in routine workflows.
- Export non-sensitive outputs such as CloudFront URL, Cognito IDs, ECR URLs, and cluster names.
- Validate configuration with `terraform fmt -check`, `terraform validate`, security scanning, and policy checks.

## 8. Deploy Workflow

### 8.1 One-time bootstrap

1. Create or select a dedicated AWS pilot account.
2. Protect the AWS root account with MFA and do not use it for deployment.
3. Create a least-privilege Terraform deployment role.
4. Run the bootstrap stack locally once.
5. Migrate foundation and runtime state to the versioned S3 backend.
6. Apply the foundation stack.
7. Configure secrets through AWS CLI or an approved secret-entry process.
8. Confirm budget notifications reach the operator.

### 8.2 Each deployment

The planned `aws-up.ps1` workflow should:

1. Verify AWS identity, account ID, region, Terraform version, Docker, and required variables.
2. Refuse to deploy to an unapproved account or region.
3. Run application tests and production builds.
4. Build Node.js and FastAPI images with a source-commit/image digest label.
5. Scan images and dependencies; fail on unresolved critical findings.
6. Push immutable images to ECR.
7. Run `terraform init`, `validate`, and `plan` for the runtime stack.
8. Require explicit confirmation of the plan and estimated cost profile.
9. Apply the runtime stack.
10. Run database bootstrap/migrations as a one-off ECS task.
11. Build and upload React assets to S3.
12. Update or invalidate CloudFront only after the API is healthy.
13. Execute health, authentication, authorization, agent, upload, admin-reporting, and non-admin-denial smoke tests.
14. Print the application URL and deployment expiration time.

Initial deployment may take 15–30 minutes because RDS, load balancers, and CloudFront are not instant. The actual duration must be measured rather than promised.

### 8.3 Tester provisioning

1. Tester sends their email address to the operator through the approved channel.
2. Operator verifies the person is authorized for the pilot.
3. Operator runs `aws-create-user.ps1` and assigns the `user` role.
4. The operator communicates the username and temporary password securely, preferably through separate channels.
5. Tester signs in and must choose a permanent password.
6. The tester receives the synthetic-data-only instructions and acknowledges them before uploading a document.
7. The operator disables the account when the person's testing period ends.

## 9. Pause and Teardown Workflows

### 9.1 Short pause

Use only for a pause shorter than seven days:

- Set ECS desired counts to zero.
- Stop the RDS instance.
- Optionally display a maintenance page in CloudFront.
- Confirm no Fargate tasks remain running.

This reduces compute charges but does not remove ALB, RDS storage, snapshots, CloudFront, Route 53, ECR, S3, WAF, or log-storage charges. RDS automatically restarts after seven stopped days.

### 9.2 Cost-minimizing teardown

The planned `aws-down.ps1` workflow should:

1. Verify the exact AWS account, region, environment, and Terraform workspace/state key.
2. Confirm no test is active.
3. Disable tester access or switch CloudFront to a maintenance page.
4. Export required administrative reports.
5. Delete or quarantine pending uploads under the retention policy.
6. Create a database snapshot or encrypted logical backup if test data must survive.
7. Record the snapshot/backup identifier for the next deployment.
8. Generate and display the Terraform destroy plan for the **runtime stack only**.
9. Require the operator to type the environment name before destruction.
10. Destroy the runtime stack.
11. Verify that no ECS tasks, load balancers, RDS instances, elastic IPs, NAT gateways, or runtime endpoints remain.
12. Confirm the foundation stack, Terraform state, Cognito users, ECR images, and approved backups still exist.
13. Print the list of resources that continue to incur storage or fixed charges.

### 9.3 Full disposal

Use only when the pilot is finished permanently:

1. Complete retention and export approvals.
2. Delete tester identities and app user mappings.
3. Delete unneeded snapshots, ECR images, S3 objects, logs, and the foundation stack.
4. Keep the Terraform state bootstrap until all other managed resources are confirmed deleted.
5. Remove the bootstrap stack last through its documented manual procedure.

## 10. Cost-Control Plan

### 10.1 Primary controls

- Destroy the runtime stack when the app is not in use.
- Do not deploy a NAT Gateway in the cost-optimized pilot profile.
- Run one task per service and cap autoscaling.
- Use small on-demand RDS and Fargate resources until measurements justify increases.
- Use Single-AZ RDS for the supervised pilot only.
- Keep CloudWatch retention short.
- Expire raw S3 uploads within 24 hours.
- Apply ECR lifecycle rules, retaining only the current and a small number of rollback images.
- Disable unused public links and tester accounts.
- Enforce per-user and tenant request/token limits in the application.
- Use deterministic mode for infrastructure smoke testing.
- Set model-provider budgets independently from infrastructure budgets.

### 10.2 Budget alarms

Terraform should create a monthly AWS cost budget whose amount and notification email are required variables. Recommended alerts:

- 50% actual spend
- 80% actual spend
- 100% actual spend
- 100% forecasted spend

Also enable cost-anomaly alerts and an AI/model budget where supported. AWS Budgets can alert on actual or forecasted spend, but billing data can be delayed; budget alerts are not an instantaneous hard cap. Application quotas and provider limits remain necessary: [Managing costs with AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html).

### 10.3 Cost estimate requirement

Before the first `terraform apply`, create an AWS Pricing Calculator estimate using the exact selected configuration. It must include:

- Fargate vCPU/memory hours for both services
- Application Load Balancer hours and LCUs
- RDS instance, storage, backup, and snapshot storage
- CloudFront requests and transfer
- S3 storage and requests
- WAF web ACL/rules/requests when enabled
- Secrets Manager secrets and API calls
- CloudWatch ingestion, retention, metrics, and alarms
- ECR storage and scanning
- Route 53 hosted zone and queries, if used
- Cognito monthly active users
- Bedrock or external model usage
- Taxes and support plan where applicable

The ALB has a per-hour charge plus LCU usage even at light traffic, so it must be included as a fixed active-environment cost: [Elastic Load Balancing pricing](https://aws.amazon.com/elasticloadbalancing/pricing/). RDS pricing includes running instance time, storage, backups, and data transfer; stopping does not eliminate storage charges: [RDS for PostgreSQL pricing](https://aws.amazon.com/rds/postgresql/pricing/).

Do not place a hard-coded dollar estimate in Terraform documentation. Save a dated calculator estimate and recheck it before each material architecture change.

## 11. Security and Privacy Requirements

- Use a dedicated pilot AWS account where practical.
- Restrict deployment access through IAM roles and MFA.
- Use HTTPS only.
- Block public S3 access.
- Keep FastAPI and RDS without public routes.
- Restrict Node.js inbound traffic to the load-balancer path.
- Use separate task and database roles for Node.js and FastAPI.
- Disable Cognito public registration.
- Require temporary-password replacement at first sign-in.
- Rate-limit login and API requests.
- Enforce U.S.-only access when required by the main PRD, while recognizing Geo-IP limitations.
- Keep the synthetic-only document rule; do not permit real client or legal proceeding documents.
- Encrypt S3, RDS, ECR, logs, secrets, and Terraform state.
- Sanitize logs and error messages.
- Run dependency, container, and Terraform security scans before apply.
- Review CloudFront, ALB, Cognito, S3, and RDS settings after every deployment.
- Treat administrator-report exports as sensitive operational records.

## 12. Backup and Restore

- Runtime teardown defaults to a final RDS snapshot unless the operator explicitly selects disposable data.
- Logical backups should be encrypted and stored in a foundation backup bucket when portability is required.
- Record the application version, migration version, and database engine version with each backup.
- The runtime stack accepts an optional approved snapshot identifier for restoration.
- Restoration runs migrations only after compatibility checks.
- Test one restore before inviting external testers.
- Document that restoring the database without the persistent Cognito pool may leave unusable identity mappings.

## 13. CI/CD Recommendation

The first supervised deployment may run from the operator's workstation. Before repeated or production deployment, move the workflow to GitHub Actions or AWS CodeBuild using short-lived role credentials through OIDC.

The pipeline must:

- Build from an approved commit.
- Run Node.js, React, Python, database-migration, and authorization tests.
- Generate an SBOM and scan dependencies/images.
- Run Terraform formatting, validation, plan, and security checks.
- Require manual approval before apply or destroy.
- Push immutable images.
- Record artifact digests and Terraform plan output.
- Never expose secrets in logs or artifacts.

## 14. Testing Plan

### 14.1 Infrastructure tests

- Terraform formatting, validation, and policy checks pass.
- A second plan immediately after apply reports no unintended drift.
- Only CloudFront/ALB exposes the intended public paths.
- FastAPI and RDS are unreachable from the public internet.
- Security-group tests prove Node.js alone can reach FastAPI and permitted database roles.
- S3 public-access checks pass.
- A runtime destroy plan contains no foundation resources.

### 14.2 Identity tests

- Public sign-up is unavailable.
- Administrator-created user receives or is given a temporary password.
- Temporary password requires a new password at first sign-in.
- Ordinary users receive `user`, not `admin`.
- Non-admin users receive HTTP 403 for administrative APIs.
- Disabled users cannot sign in or refresh access.
- One tenant cannot access another tenant's records.

### 14.3 Application tests

- Health and readiness endpoints pass.
- A deterministic agent request completes without model charges.
- A live-model request completes only after provider approval.
- PDF upload, OCR, deletion, and lifecycle behavior are verified with synthetic content.
- Timer, token, usage, and client/matter reports reconcile.
- Excel/CSV exports work.
- Public links, if enabled, can be revoked.
- Logs contain no sensitive content.

### 14.4 Cost and teardown tests

- Budget notifications are received.
- ECS desired counts are bounded.
- The expiration/safety shutdown works.
- A short pause stops tasks and RDS.
- Runtime teardown deletes ALB, ECS, RDS, and other charge-bearing runtime resources.
- Foundation state, identities, images, and approved backups survive runtime teardown.
- Runtime can be recreated from a clean database and from a retained snapshot.

## 15. Rollout Sequence

### Phase 1: Deployment prerequisites

- Implement Cognito authentication and first-password-change handling.
- Disable AWS self-registration.
- Implement account provisioning/disable scripts.
- Remove production database credentials from local SQL.
- Select upload storage approach.
- Approve model provider and region.
- Add production configuration validation.

### Phase 2: Terraform foundation

- Build bootstrap and foundation stacks.
- Configure remote state and locking.
- Add ECR, Cognito, budget, DNS/certificate options, and backup storage.
- Validate that foundation cannot be destroyed through the runtime workflow.

### Phase 3: Terraform runtime

- Add network, ALB, ECS, RDS, S3, CloudFront, logging, alarms, and IAM.
- Add migration task and deployment outputs.
- Add active/maintenance configuration.

### Phase 4: Operator scripts

- Add build/push, deploy, teardown, user-create, user-disable, and smoke-test scripts.
- Add account/region guards and typed destruction confirmation.

### Phase 5: Private validation

- Deploy with deterministic mode.
- Complete security, authorization, restore, load, and teardown tests.
- Produce the dated AWS Pricing Calculator estimate.
- Enable the approved live model and repeat evaluation tests.

### Phase 6: Limited pilot

- Invite a very small initial group.
- Monitor errors, latency, tokens, costs, and feedback daily.
- Expand only after the first review.
- Destroy the runtime at the end of each inactive testing window.

## 16. Acceptance Criteria

The AWS pilot is ready when:

1. Terraform can create a clean runtime from the approved foundation without manual console edits.
2. Terraform can destroy the runtime without deleting state, Cognito identities, ECR images, or approved backups.
3. Public self-registration is disabled.
4. The administrator can create a username and temporary password for an email address.
5. The tester must change the temporary password at first sign-in.
6. Non-admin users cannot access administrative routes or other users' data.
7. React, Node.js, FastAPI, and PostgreSQL operate with the required trust boundaries.
8. FastAPI and RDS have no public ingress.
9. Secrets do not appear in source, images, Terraform state inputs, outputs, or logs.
10. The AWS Pricing Calculator estimate and monthly budget alerts are approved.
11. Application quotas limit agent runs and tokens.
12. A final snapshot/restore and a full disposable redeployment are tested.
13. The teardown verification finds no unintended charge-bearing runtime resources.
14. All smoke, authorization, security, reporting, and synthetic-upload tests pass.
15. The operator guide documents deployment, user creation, monitoring, pause, teardown, restore, and emergency revocation.

## 17. Decisions Required Before Terraform Implementation

The following choices do not block this planning document but must be confirmed before infrastructure code is written:

### 17.1 AWS account and domain preference

This decision identifies **where the AWS resources will be created** and **what web address testers will use**. An AWS account is the billing, permissions, quota, and security boundary that contains the application resources. It is not the same thing as an application administrator account or tester username.

#### AWS account options

**Option A — Dedicated pilot AWS account (recommended)**

Create or use an AWS account devoted to this pilot. Only the NLtodtSearch resources, budgets, logs, and charges are placed in that account.

Advantages:

- Clean separation from personal, development, or other business workloads
- Easier identification of the pilot's total AWS charges
- Lower risk that Terraform modifies an unrelated resource
- Easier least-privilege deployment permissions
- Easier account-wide budget alarms, cost-anomaly alerts, and eventual cleanup
- Cleaner transition from pilot to a separately controlled production account

Considerations:

- The account must be created or added to the applicable AWS Organization.
- Root-account MFA, billing contacts, and an administrator/deployment role must be configured.
- Service quotas and model access must be checked in the new account.
- Credits or Free Tier eligibility can differ by account and must not be assumed.

There is no separate charge merely for choosing a dedicated AWS account, but every AWS service created in it is billed under that account.

**Option B — Existing AWS account**

Deploy the pilot into an account that already contains other resources.

Advantages:

- Faster if the account, payment method, IAM access, and service access already exist
- May reuse an existing domain, DNS zone, deployment role, or organizational controls

Risks and requirements:

- Pilot charges are mixed with other AWS charges unless cost-allocation tags and budgets are configured carefully.
- Terraform naming, networking, IAM, and quotas can conflict with existing resources.
- A teardown carries greater risk because unrelated resources exist in the same account.
- The deployment role must be restricted to the pilot's resource names, tags, and approved services.
- The runtime must use its own Terraform state key and unique resource-name prefix.

If an existing account is selected, the operator must provide the AWS account ID, confirm that the account is approved for testing, and identify any existing VPC, Route 53 zone, security, or billing policies that the deployment must follow.

#### Domain options

**Option A — CloudFront-generated hostname (recommended for the first pilot)**

AWS assigns an address similar to `https://d123example.cloudfront.net`. Testers use that address directly.

Advantages:

- No domain purchase is required.
- No Route 53 hosted zone is required.
- TLS is provided through CloudFront without waiting for ownership validation of a custom name.
- It is the fastest and least expensive way to begin a limited test.

Considerations:

- The address is not branded or easy to remember.
- A replacement CloudFront distribution can receive a different hostname.
- Cognito callback/logout URLs and application configuration must use the exact hostname.
- Moving to a custom domain later requires a controlled configuration update.

**Option B — Custom domain or subdomain**

Use an address such as `https://search-pilot.example.com`.

Requirements:

- The operator must own or control the domain's DNS records.
- The domain can use Route 53 or an external DNS provider.
- An AWS Certificate Manager certificate for CloudFront must be requested in `us-east-1` and validated through DNS.
- CloudFront, Cognito callback/logout URLs, CORS, cookies, and application URLs must use the custom name.
- Domain registration and Route 53 hosted-zone/query charges may apply.

Advantages:

- Stable, recognizable address for testers
- Easier transition to a broader pilot if the subdomain is retained
- Clearer user confidence and support instructions

The recommended sequence is to use the CloudFront hostname for infrastructure validation and a very small trusted group, then add a custom subdomain before a wider pilot if desired.

#### Information needed from the operator

- Dedicated or existing AWS account
- AWS account ID and approved deployment role name after the account is selected
- CloudFront hostname or custom domain
- If custom: the exact domain/subdomain and who controls its DNS
- Email address that should receive AWS budget and operational alerts

### 17.2 Model-provider choice

This decision identifies **which AI service will interpret users' natural-language requests, analyze PDFs, and perform the independent review**. Hosting the application on AWS does not automatically select or pay for an AI model. Model inference is a separate service with separate availability, privacy, latency, and token charges.

#### Option A — Deterministic local rules only

The FastAPI service uses the application's built-in rule-based behavior and makes no paid AI-model calls.

Best use:

- First infrastructure deployment
- Authentication and authorization testing
- Database migration and reporting tests
- Terraform deployment/teardown validation
- Basic smoke tests without consuming model credits

Limitations:

- It does not represent the intended conversational quality of the live application.
- PDF term selection and intent interpretation are less capable.
- It is insufficient as the only mode for evaluating the finished product with testers.

This mode should always be used for the first AWS smoke test, even when a live provider will be enabled afterward.

#### Option B — Amazon Bedrock (recommended live-provider target)

The application calls approved models through Amazon Bedrock in `us-east-1`.

Advantages:

- Authentication through AWS IAM instead of long-lived model API keys
- Model activity and charges appear within the AWS account
- Easier integration with AWS budgets, CloudWatch, CloudTrail, and regional controls
- No separate direct relationship between the application runtime and an external model API endpoint

Requirements and considerations:

- The exact generation and independent-review models must be available and approved in `us-east-1`.
- The current Anthropic/OpenAI client code must be adapted to the Bedrock APIs.
- The models must pass the existing dtSearch quality and structured-output evaluation suite.
- Model access, retention behavior, quotas, throttling, token prices, and data-handling terms must be verified for the exact model versions.
- A fallback model must not silently send data to an unapproved provider or region.

#### Option C — Existing direct Anthropic and OpenAI providers

Continue using the provider integration already present in the application: typically Anthropic for primary generation and OpenAI for independent review/fallback.

Advantages:

- Least application-code change for enabling the current live behavior
- Preserves the model combination already tested locally

Requirements and risks:

- API keys must be stored in AWS Secrets Manager and injected only into the FastAPI task.
- The ECS task needs approved outbound internet access.
- Both providers' region, retention, privacy, contractual, and data-processing terms must be approved.
- Model charges are billed by the providers, not as ordinary AWS infrastructure charges.
- AWS Budgets cannot by itself act as a reliable hard cap on invoices billed directly by another provider.
- Separate provider-side budgets, usage alerts, and hard request/token limits are required.
- Using two providers means two sets of terms, keys, quotas, failure modes, and charges.

#### Option D — Approved hybrid

Use Bedrock for one role and an external provider for another, such as Bedrock generation plus OpenAI independent review. This is permitted only when each data transfer is explicitly approved. It provides flexibility but has the highest governance and operational complexity.

#### Information needed from the operator

- Infrastructure-only deterministic testing or live-model tester access
- Bedrock, existing Anthropic/OpenAI providers, or an approved hybrid
- Exact model names after evaluation
- Maximum monthly model spend
- Per-user daily/monthly request limits
- Whether PDF contents may be transmitted to the selected provider under the synthetic-only policy

**Recommended sequence:** deploy in deterministic mode, complete the AWS smoke and security tests, benchmark approved Bedrock models, and use Bedrock if quality is acceptable. If Bedrock does not meet the evaluation requirements, use the existing external providers only through a documented pilot exception with separate spending controls.

### 17.3 Data-persistence preference

This decision identifies **what should happen to user accounts, sessions, timer records, token/usage reports, uploaded files, and database history when the charge-bearing runtime is taken down**.

`terraform destroy` removes resources; it is not the same as temporarily turning off a computer. Without a retention plan, destroying RDS permanently removes the active database. Conversely, retaining an RDS instance or snapshot continues to incur some charges.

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

#### Option B — Retain identities and a final database snapshot (recommended)

Keep the persistent Cognito user pool and create an encrypted final RDS snapshot before destroying the runtime. Restore the snapshot during the next deployment when continuity is required.

Advantages:

- Runtime compute and load-balancer charges stop after destruction.
- Tester identities remain available.
- Sessions, reports, timers, and feedback can be restored.
- The operator can choose whether to restore the latest snapshot or start clean.

Consequences:

- Snapshot storage continues to incur charges.
- Snapshots contain application data and must follow retention, access, and deletion policies.
- Restoring RDS adds deployment time.
- Database engine and migration compatibility must be checked before restoration.
- Raw PDFs should still expire independently and should not be retained merely because a database snapshot exists.

The snapshot identifier, database engine version, application version, and migration version must be recorded together.

#### Option C — Keep RDS available between test windows

Scale ECS tasks to zero but retain the running database and other foundation/runtime resources.

Advantages:

- Fastest restart
- No database restore step
- Continuous reporting history

Consequences:

- Highest idle cost of the three options
- ALB, RDS, storage, logging, and other retained resources can continue generating charges
- Stopping RDS removes instance-hour charges only temporarily; storage remains billable and AWS automatically restarts a stopped instance after seven days

This option is appropriate only for short pauses during an active test period.

#### Recommended retention behavior

- Always retain the protected Terraform state backend.
- Retain Cognito identities until the person's pilot participation ends.
- Retain ECR images needed for the current and rollback versions.
- Delete raw uploads within 24 hours regardless of runtime status.
- Export required administrative reports before teardown.
- Create a final encrypted RDS snapshot when tester sessions or feedback must survive.
- Delete older snapshots on a defined schedule.
- Destroy the runtime database without a snapshot only when the operator explicitly confirms the data is disposable.
- Delete Cognito identities, snapshots, artifacts, and logs when the pilot ends permanently and retention approval is complete.

#### Information needed from the operator

- Whether tester sessions and feedback must survive between deployments
- Whether the same tester accounts should work after redeployment
- Required retention period for database snapshots and administrative exports
- Whether each test cycle should start with an empty database or restore the latest approved snapshot
- Whether there is any data that must never be included in a snapshot

### 17.4 Remaining implementation choices

1. **AWS account:** dedicated pilot account or an existing account, as described in Section 17.1.
2. **Domain:** CloudFront-generated hostname or a custom domain, as described in Section 17.1.
3. **Model provider:** deterministic, Bedrock, approved external providers, or hybrid, as described in Section 17.2.
4. **Persistence:** disposable, snapshot-based, or continuously retained database, as described in Section 17.3.
5. **Uploads:** complete the S3 migration before the pilot or accept a documented small-pilot exception.
6. **Budget:** monthly AWS infrastructure limit and separate model-spend limit.
7. **Invitation delivery:** operator communicates credentials manually or Cognito sends the invitation email.
8. **Administrator MFA:** recommended enabled for the pilot.
9. **WAF:** enable from the first pilot or immediately before public-link testing.
10. **Expected scale:** number of invited users, simultaneous users, and agent runs per day.

## 18. Recommended Defaults

Approved pilot defaults and decisions are:

- Existing approved AWS account
- `us-east-1` deployment region
- Terraform state bucket: `20261215-agenticnltodtsearch-<AWS-account-id>`
- Custom domain `hancock-ai-engineering.com`
- U.S. geographic Bedrock inference only
- Primary model: Claude Opus 5.5 (`us.anthropic.claude-opus-5-5`)
- Independent review model: GPT-6 Luna (`us.openai.gpt-6-luna`)
- Cognito administrator-created users with self-registration disabled
- Operator-supplied username and Cognito temporary password
- Forced password change on first sign-in
- Administrator MFA enabled
- Fully disposable pilot resources, identities, database, uploads, logs, and history
- Retain only Terraform state until resource deletion is verified
- No final database snapshot or application-data retention
- One Node.js and one FastAPI Fargate task, maximum two each
- Public-subnet Fargate egress with strict security groups for the pilot, no NAT Gateway
- Single-AZ small RDS PostgreSQL instance
- No automated database backups for the disposable pilot
- 7-day CloudWatch application-log retention
- S3 uploads deleted within 24 hours
- WAF enabled before more than a small trusted test group is invited
- Deterministic deployment smoke test followed by an approved live-model test
- Approved monthly AWS budget alert threshold: `$75 USD`
- Approved fixed safety shutdown: stop ECS services and RDS 12 hours after deployment
- Budget alerts at 50%, 80%, 100% actual, and 100% forecasted spend

## 19. Definition of Done

Deployment planning is complete when the required decisions are approved. Deployment implementation is complete only when the Terraform stacks, operator scripts, Cognito integration, secure database bootstrap, upload handling, cost controls, monitoring, backup/restore, automated tests, and teardown verification meet the acceptance criteria above.
