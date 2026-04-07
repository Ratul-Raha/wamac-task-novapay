const { pool } = require('../../db');

async function createPayrollJob(data) {
  const { employerId, totalAmount, employeeCount, status, fileName } = data;
  
  const result = await pool.query(
    `INSERT INTO payroll_jobs (employer_id, total_amount, employee_count, status, file_name)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [employerId, totalAmount, employeeCount, status || 'pending', fileName]
  );

  return result.rows[0];
}

async function getPayrollJobById(id) {
  const result = await pool.query('SELECT * FROM payroll_jobs WHERE id = $1', [id]);
  return result.rows[0];
}

async function updatePayrollJobStatus(id, status, summary = null) {
  const result = await pool.query(
    'UPDATE payroll_jobs SET status = $1, summary = $2, completed_at = CURRENT_TIMESTAMP WHERE id = $3 RETURNING *',
    [status, summary ? JSON.stringify(summary) : null, id]
  );
  return result.rows[0];
}

async function addPayrollEmployee(jobId, employeeData) {
  const { employeeAccountId, amount, employeeId } = employeeData;
  
  const result = await pool.query(
    `INSERT INTO payroll_employees (job_id, employee_id, employee_account_id, amount, status)
     VALUES ($1, $2, $3, $4, 'pending')
     RETURNING *`,
    [jobId, employeeId, employeeAccountId, amount]
  );

  return result.rows[0];
}

async function getPayrollEmployees(jobId) {
  const result = await pool.query(
    'SELECT * FROM payroll_employees WHERE job_id = $1',
    [jobId]
  );
  return result.rows;
}

async function processPayrollJob(jobId) {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    const jobResult = await client.query('SELECT * FROM payroll_jobs WHERE id = $1', [jobId]);
    const job = jobResult.rows[0];
    
    if (!job) {
      throw { status: 404, message: 'Payroll job not found' };
    }
    
    await client.query('UPDATE payroll_jobs SET status = $1 WHERE id = $2', ['processing', jobId]);
    
    const employeesResult = await client.query('SELECT * FROM payroll_employees WHERE job_id = $1', [jobId]);
    let processed = 0;
    let failed = 0;
    
    for (const emp of employeesResult.rows) {
      try {
        const senderResult = await client.query('SELECT * FROM accounts WHERE id = $1', [job.employer_id]);
        
        if (senderResult.rows.length === 0 || parseFloat(senderResult.rows[0].balance) < parseFloat(emp.amount)) {
          await client.query('UPDATE payroll_employees SET status = $1 WHERE id = $2', ['failed', emp.id]);
          failed++;
          continue;
        }
        
        await client.query(
          'UPDATE accounts SET balance = balance - $1 WHERE id = $2',
          [emp.amount, job.employer_id]
        );
        
        await client.query(
          'UPDATE accounts SET balance = balance + $1 WHERE id = $2',
          [emp.amount, emp.employee_account_id]
        );
        
        await client.query('UPDATE payroll_employees SET status = $1 WHERE id = $2', ['completed', emp.id]);
        processed++;
      } catch (err) {
        await client.query('UPDATE payroll_employees SET status = $1 WHERE id = $2', ['failed', emp.id]);
        failed++;
      }
    }
    
    const summary = {
      total: employeesResult.rows.length,
      processed,
      failed,
      successfulAmount: processed * (employeesResult.rows[0]?.amount || 0)
    };
    
    await updatePayrollJobStatus.call({ pool: client }, jobId, 'completed', summary);
    
    await client.query('COMMIT');
    
    return summary;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  createPayrollJob,
  getPayrollJobById,
  updatePayrollJobStatus,
  addPayrollEmployee,
  getPayrollEmployees,
  processPayrollJob
};