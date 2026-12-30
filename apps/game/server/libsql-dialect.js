import { SqliteAdapter, SqliteIntrospector, SqliteQueryCompiler } from 'kysely';

/** Lets Kysely, and through it Better Auth, talk to Turso or a local file with a client from @libsql/client. */
export const createLibsqlDialect = client => ({
  createAdapter: () => new SqliteAdapter(),
  createIntrospector: db => new SqliteIntrospector(db),
  createQueryCompiler: () => new SqliteQueryCompiler(),
  createDriver: () => ({
    init: async () => {},
    acquireConnection: async () => createConnection(client),
    beginTransaction: connection => connection.begin(),
    commitTransaction: connection => connection.end('commit'),
    rollbackTransaction: connection => connection.end('rollback'),
    releaseConnection: async connection => connection.release(),
    destroy: async () => {},
  }),
});

function createConnection(client) {
  let transaction = null;
  return {
    async executeQuery({ sql, parameters }) {
      const { rows, rowsAffected, lastInsertRowid } = await (transaction ?? client).execute({ sql, args: [...parameters] });
      return { rows, numAffectedRows: BigInt(rowsAffected), insertId: lastInsertRowid };
    },
    async *streamQuery() {
      throw new Error('Streaming is not supported.');
    },
    async begin() {
      transaction = await client.transaction('write');
    },
    async end(how) {
      await transaction[how]();
      transaction = null;
    },
    release() {
      transaction?.close();
      transaction = null;
    },
  };
}
