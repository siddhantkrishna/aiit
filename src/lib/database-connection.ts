export function securePostgresPoolConfig(databaseUrl: string, caCertificate = process.env.DATABASE_SSL_CA) {
  let url: URL;
  try { url = new URL(databaseUrl); }
  catch { throw new Error("DATABASE_URL must be a PostgreSQL connection URL"); }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must use the postgres or postgresql protocol");
  }
  // URL sslmode/ssl parameters can replace node-postgres' explicit TLS object.
  // Remove those switches so verified certificate validation is authoritative.
  for (const key of [...url.searchParams.keys()]) {
    if (key.toLowerCase() === "sslmode" || key.toLowerCase() === "ssl") url.searchParams.delete(key);
  }
  const ca = caCertificate?.replace(/\\n/g, "\n").trim();
  if (ca && (!ca.includes("-----BEGIN CERTIFICATE-----") || !ca.includes("-----END CERTIFICATE-----"))) {
    throw new Error("DATABASE_SSL_CA must contain a PEM-encoded root certificate");
  }
  return {
    connectionString: url.toString(),
    ssl: { ...(ca ? { ca } : {}), rejectUnauthorized: true as const },
  };
}
