const fs = require('fs');
const postmanToOpenApi = require('postman-to-openapi');

const raw = fs.readFileSync('./postman_collection.json', 'utf-8');

// Strip out lines starting with // inside JSON strings (or just strip // descriptions entirely, but we might want them as descriptions).
// The issue with postman-to-openapi is it crashes if the JSON is malformed. But postman_collection.json IS valid JSON.
// What crashes postman-to-openapi is usually variables inside the raw JSON body that it tries to parse as JSON.
// Example: { "name": "{{name}}" } -> if postman-to-openapi tries to parse it, it might fail if it's not strictly valid. 
// Also // comments inside the raw body of requests make the JSON invalid.
// Let's strip `// comment` lines from the raw request bodies before conversion.

const col = JSON.parse(raw);

const cleanRawBody = (obj) => {
  if (obj && obj.item) {
    obj.item.forEach(cleanRawBody);
  }
  if (obj && obj.request && obj.request.body && obj.request.body.raw) {
    obj.request.body.raw = obj.request.body.raw
      .split('\n')
      .filter(line => !line.trim().startsWith('//'))
      .join('\n')
      .replace(/\{\{[^}]+\}\}/g, 'dummy');
    
    // Force valid json format
    if (obj.request.body.raw.trim().startsWith('{') || obj.request.body.raw.trim().startsWith('[')) {
      try {
        JSON.parse(obj.request.body.raw);
      } catch (e) {
        console.log(`Replacing bad json in request: ${obj.name}`);
        obj.request.body.raw = '{}';
      }
    }
  }
  
  if (obj && obj.request && obj.request.url) {
    if (typeof obj.request.url === 'string') {
       obj.request.url = { raw: obj.request.url, path: obj.request.url.split('?')[0].split('/'), query: [], host: ['{{baseUrl}}'] };
    }
    if (!obj.request.url.query) obj.request.url.query = [];
    if (!obj.request.url.variable) obj.request.url.variable = [];
  }
  if (obj && obj.request && !obj.request.header) {
    obj.request.header = [];
  }
};

cleanRawBody(col);

let cleanString = JSON.stringify(col, null, 2);
cleanString = cleanString.replace(/\{\{baseUrl\}\}/g, 'http://localhost:3000');

fs.writeFileSync('./postman_collection_clean.json', cleanString);

const convert = async () => {
  try {
    const result = await postmanToOpenApi('./postman_collection_clean.json', './openapi.yaml', { defaultTag: 'General' });
    console.log('Successfully generated openapi.yaml');
    fs.unlinkSync('./postman_collection_clean.json');
  } catch (err) {
    console.error('Failed to convert:', err);
  }
};

convert();
