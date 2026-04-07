const express = require('express');
const { 
  createPayrollJob, 
  getPayrollJobById, 
  addPayrollEmployee, 
  getPayrollEmployees,
  processPayrollJob
} = require('./payroll.model');
const { authMiddleware } = require('../auth/auth.middleware');

const router = express.Router();

function parseCSV(csvContent) {
  const lines = csvContent.trim().split('\n');
  const employees = [];
  
  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].split(',');
    if (parts.length >= 3) {
      employees.push({
        employeeId: parts[0].trim(),
        employeeAccountId: parts[1].trim(),
        amount: parseFloat(parts[2].trim())
      });
    }
  }
  
  return employees;
}

router.post('/upload', authMiddleware(), async (req, res) => {
  try {
    const { employerId, csvContent, fileName } = req.body;
    
    if (!employerId || !csvContent) {
      return res.status(400).json({ error: 'employerId and csvContent are required' });
    }
    
    const employees = parseCSV(csvContent);
    
    if (employees.length === 0) {
      return res.status(400).json({ error: 'No valid employee records found in CSV' });
    }
    
    const totalAmount = employees.reduce((sum, emp) => sum + emp.amount, 0);
    
    const job = await createPayrollJob({
      employerId,
      totalAmount,
      employeeCount: employees.length,
      status: 'pending',
      fileName: fileName || 'payroll.csv'
    });
    
    for (const emp of employees) {
      await addPayrollEmployee(job.id, emp);
    }
    
    processPayrollJob(job.id).catch(err => console.error('Payroll processing error:', err));
    
    res.status(201).json({
      jobId: job.id,
      status: job.status,
      totalAmount,
      employeeCount: employees.length,
      message: 'Payroll uploaded. Processing started.'
    });
  } catch (err) {
    console.error('Payroll upload error:', err);
    res.status(500).json({ error: 'Failed to upload payroll' });
  }
});

router.get('/:jobId/status', async (req, res) => {
  try {
    const { jobId } = req.params;
    const job = await getPayrollJobById(jobId);
    
    if (!job) {
      return res.status(404).json({ error: 'Payroll job not found' });
    }
    
    const employees = await getPayrollEmployees(jobId);
    
    const summary = {
      total: employees.length,
      completed: employees.filter(e => e.status === 'completed').length,
      failed: employees.filter(e => e.status === 'failed').length,
      pending: employees.filter(e => e.status === 'pending').length
    };
    
    res.json({
      jobId: job.id,
      status: job.status,
      totalAmount: parseFloat(job.total_amount),
      employeeCount: parseInt(job.employee_count),
      summary,
      createdAt: job.created_at,
      completedAt: job.completed_at
    });
  } catch (err) {
    console.error('Get payroll status error:', err);
    res.status(500).json({ error: 'Failed to get payroll status' });
  }
});

router.get('/:jobId/report', async (req, res) => {
  try {
    const { jobId } = req.params;
    const job = await getPayrollJobById(jobId);
    
    if (!job) {
      return res.status(404).json({ error: 'Payroll job not found' });
    }
    
    if (job.status !== 'completed') {
      return res.status(400).json({ error: 'Payroll job not yet completed' });
    }
    
    const employees = await getPayrollEmployees(jobId);
    const summary = job.summary ? JSON.parse(job.summary) : null;
    
    res.json({
      jobId: job.id,
      employerId: job.employer_id,
      status: job.status,
      totalAmount: parseFloat(job.total_amount),
      employeeCount: parseInt(job.employee_count),
      fileName: job.file_name,
      summary,
      employees: employees.map(e => ({
        employeeId: e.employee_id,
        employeeAccountId: e.employee_account_id,
        amount: parseFloat(e.amount),
        status: e.status
      })),
      createdAt: job.created_at,
      completedAt: job.completed_at
    });
  } catch (err) {
    console.error('Get payroll report error:', err);
    res.status(500).json({ error: 'Failed to get payroll report' });
  }
});

module.exports = router;