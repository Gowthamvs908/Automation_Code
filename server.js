const express = require('express');
const axios = require('axios');
const path = require('path');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;
const APIFY_BASE = 'https://api.apify.com/v2';

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ─── Helpers ──────────────────────────────────────────────────────────────────

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Starts an Apify actor run and polls until completion, then returns dataset items.
 */
async function runApifyActor(apiKey, actorId, input, maxResults) {
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };

  // Convert actor ID "user/name" → "user~name" for URL
  const actorSlug = actorId.replace('/', '~');

  // Start run
  const runRes = await axios.post(
    `${APIFY_BASE}/acts/${actorSlug}/runs`,
    input,
    { headers, timeout: 30000 }
  );

  const runId = runRes.data.data.id;
  const datasetId = runRes.data.data.defaultDatasetId;

  // Poll until finished (max 7 minutes)
  const deadline = Date.now() + 7 * 60 * 1000;
  let status = 'RUNNING';

  while (['RUNNING', 'READY'].includes(status) && Date.now() < deadline) {
    await sleep(6000);
    const statusRes = await axios.get(`${APIFY_BASE}/actor-runs/${runId}`, { headers });
    status = statusRes.data.data.status;
  }

  if (!['SUCCEEDED'].includes(status)) {
    throw new Error(`Actor run ended with status: ${status}`);
  }

  // Fetch results
  const itemsRes = await axios.get(`${APIFY_BASE}/datasets/${datasetId}/items`, {
    headers,
    params: { limit: maxResults, format: 'json' },
  });

  return itemsRes.data;
}

// ─── Date-filter normalizers ──────────────────────────────────────────────────

const LINKEDIN_DATE_MAP = {
  past24Hours: 'past-24h',
  pastWeek: 'past-week',
  pastMonth: 'past-month',
  '': '',
};

// ─── Job normalizers ──────────────────────────────────────────────────────────

function normalizeLinkedIn(job, index) {
  return {
    id: job.id || job.jobId || `li-${index}-${Date.now()}`,
    title: job.title || job.position || job.jobTitle || '',
    company: job.company || job.companyName || job.employer || '',
    location: job.location || job.place || job.jobLocation || '',
    description: job.description || job.descriptionText || job.jobDescription || '',
    url: job.url || job.jobUrl || job.link || job.applyUrl || '',
    postedDate: job.postedDate || job.publishedAt || job.date || job.listedAt || '',
    jobType: job.jobType || job.employmentType || job.workType || '',
    salary: job.salary || job.salaryRange || job.compensationText || '',
    source: 'linkedin',
  };
}

function normalizeNaukri(job, index) {
  return {
    id: job.jobId || job.id || `nk-${index}-${Date.now()}`,
    title: job.title || job.jobTitle || job.designation || '',
    company: job.company || job.companyName || job.employer || '',
    location: job.location || job.jobLocation || job.city || '',
    description: job.description || job.jobDescription || job.snippet || '',
    url: job.url || job.jobUrl || job.applyUrl || job.link || '',
    postedDate: job.postedDate || job.date || job.freshnessCount || '',
    jobType: job.jobType || job.employmentType || '',
    salary: job.salary || job.salaryDetail || job.ctc || '',
    experience: job.experience || job.experienceRange || job.expRange || '',
    source: 'naukri',
  };
}

// ─── Resume Matching ──────────────────────────────────────────────────────────

const STOP_WORDS = new Set([
  'the','a','an','and','or','but','in','on','at','to','for','of','with','by',
  'from','up','about','into','through','during','is','are','was','were','be',
  'been','being','have','has','had','do','does','did','will','would','could',
  'should','may','might','shall','can','we','our','you','your','he','she','it',
  'they','them','their','my','i','me','him','her','us','who','which','that',
  'this','these','those','am','also','more','some','such','other','than','so',
  'if','as','not','no','nor','yet','both','either','neither','just','because',
  'well','within','any','all','each','few','most','work','working','experience',
  'years','year','role','company','position','job','team','skills','skill',
  'knowledge','ability','looking','seeking','must','required','preferred',
  'strong','good','excellent','great','please','apply','opportunity',
]);

const TECH_SKILLS = new Set([
  'python','java','javascript','typescript','react','angular','vue','node',
  'nodejs','express','django','flask','spring','hibernate','sql','mysql',
  'postgresql','mongodb','redis','elasticsearch','aws','azure','gcp','docker',
  'kubernetes','terraform','jenkins','git','ci/cd','agile','scrum','rest','api',
  'graphql','microservices','machine learning','deep learning','nlp','tensorflow',
  'pytorch','data science','hadoop','spark','kafka','linux','unix','bash',
  'c++','c#','golang','rust','scala','kotlin','swift','php','html','css',
  'sass','webpack','tailwind','bootstrap','redux','next.js','nuxt','gatsby',
  'svelte','flutter','react native','android','ios','selenium','cypress',
  'jest','junit','pytest','devops','sre','blockchain','solidity','web3',
  'pandas','numpy','scikit','airflow','dbt','snowflake','bigquery','tableau',
  'powerbi','excel','jira','confluence','figma','sketch','photoshop',
]);

function extractKeywords(text) {
  if (!text) return [];
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s+#.]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 2 && !STOP_WORDS.has(w));

  const bigrams = [];
  for (let i = 0; i < words.length - 1; i++) {
    if (!STOP_WORDS.has(words[i]) && !STOP_WORDS.has(words[i + 1])) {
      bigrams.push(`${words[i]} ${words[i + 1]}`);
    }
  }
  return [...new Set([...words, ...bigrams])];
}

function calculateRelevancy(jobs, resumeText) {
  if (!resumeText || resumeText.trim().length < 50) {
    return jobs.map(job => ({
      ...job,
      relevancyScore: 0,
      matchedKeywords: [],
      fitReasons: ['Add your resume for AI-powered relevancy scoring'],
    }));
  }

  const resumeKeywords = extractKeywords(resumeText);

  return jobs
    .map(job => {
      const jobText = `${job.title} ${job.company} ${job.description}`.toLowerCase();

      const matched = [];
      const techMatches = [];

      for (const kw of resumeKeywords) {
        if (jobText.includes(kw)) {
          matched.push(kw);
          if (TECH_SKILLS.has(kw)) techMatches.push(kw);
        }
      }

      // Weighted score: tech skills count double
      const weighted = (matched.length + techMatches.length) / Math.max(resumeKeywords.length, 1);
      const score = Math.min(Math.round(weighted * 160), 100);

      const fitReasons = [];
      if (techMatches.length > 0) {
        fitReasons.push(`Technical skills match: ${techMatches.slice(0, 6).join(', ')}`);
      }
      const domainMatches = matched.filter(k => !TECH_SKILLS.has(k) && k.length > 4);
      if (domainMatches.length > 0) {
        fitReasons.push(`Domain keywords match: ${domainMatches.slice(0, 5).join(', ')}`);
      }
      if (score >= 70) fitReasons.push('Strong overall profile alignment with this role');
      else if (score >= 50) fitReasons.push('Good profile match with clear growth potential');
      else if (score >= 30) fitReasons.push('Partial skill alignment — consider upskilling gaps');
      else fitReasons.push('Limited keyword overlap — role may require different expertise');

      return {
        ...job,
        relevancyScore: score,
        matchedKeywords: [...new Set(matched)].slice(0, 20),
        fitReasons,
      };
    })
    .sort((a, b) => b.relevancyScore - a.relevancyScore);
}

// ─── API Routes ───────────────────────────────────────────────────────────────

app.post('/api/fetch-linkedin', async (req, res) => {
  const { apifyKey, actorId, jobTitle, location, datePosted, maxResults } = req.body;

  try {
    const input = {
      queries: [jobTitle + (location ? ` in ${location}` : '')],
      location: location || undefined,
      datePosted: LINKEDIN_DATE_MAP[datePosted] || undefined,
      limit: parseInt(maxResults) || 25,
      // Alternate field names used by different actors
      locationFilter: location || undefined,
      datePostedFilter: datePosted || undefined,
      rows: parseInt(maxResults) || 25,
      maxResults: parseInt(maxResults) || 25,
    };

    const raw = await runApifyActor(apifyKey, actorId, input, parseInt(maxResults) || 25);
    const jobs = raw.map((j, i) => normalizeLinkedIn(j, i));
    res.json({ success: true, jobs, count: jobs.length });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/fetch-naukri', async (req, res) => {
  const { apifyKey, actorId, jobTitle, location, maxResults } = req.body;

  try {
    const input = {
      keyword: jobTitle,
      keywords: jobTitle,
      query: jobTitle,
      location: location || '',
      city: location || '',
      rows: parseInt(maxResults) || 25,
      limit: parseInt(maxResults) || 25,
      maxResults: parseInt(maxResults) || 25,
    };

    const raw = await runApifyActor(apifyKey, actorId, input, parseInt(maxResults) || 25);
    const jobs = raw.map((j, i) => normalizeNaukri(j, i));
    res.json({ success: true, jobs, count: jobs.length });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/score-jobs', (req, res) => {
  try {
    const { jobs, resume } = req.body;
    const scored = calculateRelevancy(jobs, resume);
    res.json({ success: true, jobs: scored });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Serve frontend
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`\n🚀  JobMatch AI running at http://localhost:${PORT}\n`);
});
