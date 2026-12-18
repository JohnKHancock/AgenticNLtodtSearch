import {
  CognitoIdentityProviderClient,
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminDeleteUserCommand,
  AdminGetUserCommand,
  AdminListGroupsForUserCommand,
  AdminUserGlobalSignOutCommand,
  InitiateAuthCommand,
  ListUsersCommand,
  RespondToAuthChallengeCommand,
  type AuthenticationResultType,
} from "@aws-sdk/client-cognito-identity-provider";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { CognitoJwtVerifier } from "aws-jwt-verify";

const region = process.env.AWS_REGION ?? "us-east-1";
const cognitoClientId = process.env.COGNITO_CLIENT_ID ?? "";
const cognitoUserPoolId = process.env.COGNITO_USER_POOL_ID ?? "";
const uploadBucket = process.env.UPLOAD_BUCKET ?? "";

const cognito = new CognitoIdentityProviderClient({ region });
const s3 = new S3Client({ region });

export const cognitoEnabled = process.env.AUTH_MODE === "cognito";
export const s3UploadsEnabled = Boolean(uploadBucket);
const userStatusCache = new Map<string, { enabled: boolean; expires: number }>();

export type ManagedCognitoUser = {
  username: string;
  email: string;
  enabled: boolean;
  status: string;
  role: "user" | "expert" | "admin";
  createdAt: string | null;
};

type VerifiedIdentity = {
  subject: string;
  username: string;
  email: string;
  groups: string[];
};

function requireCognitoConfiguration() {
  if (!cognitoClientId || !cognitoUserPoolId) {
    throw new Error("COGNITO_CLIENT_ID and COGNITO_USER_POOL_ID are required when AUTH_MODE=cognito");
  }
}

async function verifyAuthentication(result?: AuthenticationResultType): Promise<VerifiedIdentity> {
  const idToken = result?.IdToken;
  if (!idToken) throw new Error("Cognito did not return an ID token");
  requireCognitoConfiguration();
  const verifier = CognitoJwtVerifier.create({ userPoolId: cognitoUserPoolId, tokenUse: "id", clientId: cognitoClientId });
  const payload = await verifier.verify(idToken);
  const groups = Array.isArray(payload["cognito:groups"])
    ? payload["cognito:groups"].map(String)
    : [];
  return {
    subject: payload.sub,
    username: String(payload["cognito:username"] ?? payload.username ?? ""),
    email: String(payload.email ?? "").toLowerCase(),
    groups,
  };
}

export async function cognitoSignIn(username: string, password: string) {
  requireCognitoConfiguration();
  const response = await cognito.send(new InitiateAuthCommand({
    ClientId: cognitoClientId,
    AuthFlow: "USER_PASSWORD_AUTH",
    AuthParameters: { USERNAME: username, PASSWORD: password },
  }));
  if (response.ChallengeName === "NEW_PASSWORD_REQUIRED") {
    return { challenge: true as const, session: response.Session ?? "", username };
  }
  return { challenge: false as const, identity: await verifyAuthentication(response.AuthenticationResult) };
}

export async function cognitoSetNewPassword(username: string, newPassword: string, session: string) {
  requireCognitoConfiguration();
  const response = await cognito.send(new RespondToAuthChallengeCommand({
    ClientId: cognitoClientId,
    ChallengeName: "NEW_PASSWORD_REQUIRED",
    Session: session,
    ChallengeResponses: { USERNAME: username, NEW_PASSWORD: newPassword },
  }));
  return verifyAuthentication(response.AuthenticationResult);
}

export async function cognitoUserEnabled(username: string): Promise<boolean> {
  if (!cognitoEnabled) return true;
  requireCognitoConfiguration();
  const cached = userStatusCache.get(username);
  if (cached && cached.expires > Date.now()) return cached.enabled;
  try {
    const response = await cognito.send(new AdminGetUserCommand({ UserPoolId: cognitoUserPoolId, Username: username }));
    const enabled = response.Enabled !== false;
    userStatusCache.set(username, { enabled, expires: Date.now() + 30_000 });
    return enabled;
  } catch {
    return false;
  }
}

function attributeValue(attributes: { Name?: string; Value?: string }[] | undefined, name: string): string {
  return attributes?.find((attribute) => attribute.Name === name)?.Value ?? "";
}

export async function listManagedCognitoUsers(): Promise<ManagedCognitoUser[]> {
  requireCognitoConfiguration();
  const users: ManagedCognitoUser[] = [];
  let paginationToken: string | undefined;
  do {
    const page = await cognito.send(new ListUsersCommand({ UserPoolId: cognitoUserPoolId, PaginationToken: paginationToken, Limit: 60 }));
    const mapped = await Promise.all((page.Users ?? []).map(async (user) => {
      const username = user.Username ?? "";
      const groupResult = await cognito.send(new AdminListGroupsForUserCommand({ UserPoolId: cognitoUserPoolId, Username: username, Limit: 10 }));
      const groups = (groupResult.Groups ?? []).map((group) => group.GroupName);
      const role = groups.includes("admins") ? "admin" : groups.includes("experts") ? "expert" : "user";
      return {
        username,
        email: attributeValue(user.Attributes, "email").toLowerCase(),
        enabled: user.Enabled !== false,
        status: user.UserStatus ?? "UNKNOWN",
        role,
        createdAt: user.UserCreateDate?.toISOString() ?? null,
      } satisfies ManagedCognitoUser;
    }));
    users.push(...mapped);
    paginationToken = page.PaginationToken;
  } while (paginationToken);
  return users.sort((left, right) => left.username.localeCompare(right.username));
}

export async function createManagedCognitoUser(input: { username: string; email: string; temporaryPassword: string; role: "user" | "expert" | "admin" }) {
  requireCognitoConfiguration();
  const groupName = input.role === "admin" ? "admins" : input.role === "expert" ? "experts" : "users";
  await cognito.send(new AdminCreateUserCommand({
    UserPoolId: cognitoUserPoolId,
    Username: input.username,
    TemporaryPassword: input.temporaryPassword,
    MessageAction: "SUPPRESS",
    UserAttributes: [
      { Name: "email", Value: input.email },
      { Name: "email_verified", Value: "true" },
    ],
  }));
  try {
    await cognito.send(new AdminAddUserToGroupCommand({ UserPoolId: cognitoUserPoolId, Username: input.username, GroupName: groupName }));
  } catch (error) {
    await cognito.send(new AdminDeleteUserCommand({ UserPoolId: cognitoUserPoolId, Username: input.username })).catch(() => undefined);
    throw error;
  }
  return { username: input.username, email: input.email, role: input.role, status: "FORCE_CHANGE_PASSWORD", enabled: true };
}

export async function deleteManagedCognitoUser(username: string): Promise<void> {
  requireCognitoConfiguration();
  await cognito.send(new AdminUserGlobalSignOutCommand({ UserPoolId: cognitoUserPoolId, Username: username })).catch(() => undefined);
  await cognito.send(new AdminDeleteUserCommand({ UserPoolId: cognitoUserPoolId, Username: username }));
  userStatusCache.delete(username);
}

export async function putPdf(key: string, content: Buffer) {
  if (!uploadBucket) throw new Error("UPLOAD_BUCKET is not configured");
  await s3.send(new PutObjectCommand({
    Bucket: uploadBucket,
    Key: key,
    Body: content,
    ContentType: "application/pdf",
    ServerSideEncryption: "AES256",
  }));
}

export async function getPdf(key: string): Promise<Buffer> {
  if (!uploadBucket) throw new Error("UPLOAD_BUCKET is not configured");
  const response = await s3.send(new GetObjectCommand({ Bucket: uploadBucket, Key: key }));
  if (!response.Body) throw new Error("The uploaded object is empty");
  return Buffer.from(await response.Body.transformToByteArray());
}

export async function deletePdf(key: string) {
  if (!uploadBucket) return;
  await s3.send(new DeleteObjectCommand({ Bucket: uploadBucket, Key: key }));
}
