const { pool } = require('../../db');

async function createAuditLog(data) {
  const { userId, action, resourceType, resourceId, details, ipAddress, userAgent } = data;

  const result = await pool.query(
    `INSERT INTO audit_logs (user_id, action, resource_type, resource_id, details, ip_address, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [userId, action, resourceType, resourceId, JSON.stringify(details || {}), ipAddress, userAgent]
  );

  return result.rows[0];
}

async function getAuditLogs(filters = {}) {
  const { userId, action, resourceType, startDate, endDate, limit = 100, offset = 0 } = filters;

  let query = 'SELECT * FROM audit_logs WHERE 1=1';
  const params = [];
  let paramIndex = 1;

  if (userId) {
    query += ` AND user_id = $${paramIndex++}`;
    params.push(userId);
  }

  if (action) {
    query += ` AND action = $${paramIndex++}`;
    params.push(action);
  }

  if (resourceType) {
    query += ` AND resource_type = $${paramIndex++}`;
    params.push(resourceType);
  }

  if (startDate) {
    query += ` AND created_at >= $${paramIndex++}`;
    params.push(startDate);
  }

  if (endDate) {
    query += ` AND created_at <= $${paramIndex++}`;
    params.push(endDate);
  }

  query += ` ORDER BY created_at DESC LIMIT $${paramIndex++} OFFSET $${paramIndex++}`;
  params.push(limit, offset);

  const result = await pool.query(query, params);
  return result.rows;
}

function auditMiddleware(action, resourceType) {
  return async (req, res, next) => {
    const originalSend = res.send;
    
    res.send = function(body) {
      const statusCode = res.statusCode;
      const userId = req.user?.id;
      const ipAddress = req.ip || req.connection?.remoteAddress;
      const userAgent = req.get('User-Agent');
      
      if (statusCode >= 200 && statusCode < 300) {
        createAuditLog({
          userId,
          action,
          resourceType,
          resourceId: req.params?.id,
          details: { method: req.method, path: req.path, body: req.body },
          ipAddress,
          userAgent
        }).catch(err => console.error('Audit log error:', err));
      }
      
      return originalSend.call(this, body);
    };
    
    next();
  };
}

module.exports = {
  createAuditLog,
  getAuditLogs,
  auditMiddleware
};
