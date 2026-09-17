const fs = require('fs');

const collectionPath = './postman_collection.json';
const col = JSON.parse(fs.readFileSync(collectionPath, 'utf8'));

const adminApp = col.item.find(i => i.name === '💻 Web App (Admin/Staff/Distributor)');

// Add export=csv to Users -> Get Users
const usersFolder = adminApp.item.find(i => i.name === 'Users');
if (usersFolder) {
  const getUsers = usersFolder.item.find(i => i.name === 'Get Users' || i.name === 'Get Customers');
  if (getUsers && getUsers.request && getUsers.request.url.query) {
    if (!getUsers.request.url.query.find(q => q.key === 'export')) {
      getUsers.request.url.query.push({ key: 'export', value: 'csv', description: 'Set to "csv" to download list as a CSV file' });
    }
  }
}

// Add export=csv to Orders -> Get Orders
const ordersFolder = adminApp.item.find(i => i.name === 'Orders');
if (ordersFolder) {
  const getOrders = ordersFolder.item.find(i => i.name.toLowerCase().includes('get orders'));
  if (getOrders && getOrders.request && getOrders.request.url.query) {
    if (!getOrders.request.url.query.find(q => q.key === 'export')) {
      getOrders.request.url.query.push({ key: 'export', value: 'csv', description: 'Set to "csv" to download list as a CSV file' });
    }
  }
}

// Add export=csv to Distributors -> Get Distributors
const distFolder = adminApp.item.find(i => i.name === 'Distributors');
if (distFolder) {
  const getDist = distFolder.item.find(i => i.name.toLowerCase().includes('get distributors'));
  if (getDist && getDist.request && getDist.request.url.query) {
    if (!getDist.request.url.query.find(q => q.key === 'export')) {
      getDist.request.url.query.push({ key: 'export', value: 'csv', description: 'Set to "csv" to download list as a CSV file' });
    }
  }
}

// Add export=csv to Sources -> Get Sources
const sourcesFolder = adminApp.item.find(i => i.name === 'Sources');
if (sourcesFolder) {
  const getSources = sourcesFolder.item.find(i => i.name.toLowerCase().includes('get sources'));
  if (getSources && getSources.request && getSources.request.url.query) {
    if (!getSources.request.url.query.find(q => q.key === 'export')) {
      getSources.request.url.query.push({ key: 'export', value: 'csv', description: 'Set to "csv" to download list as a CSV file' });
    }
  }
}

// Add export=csv to Items -> Get Items
const itemsFolder = adminApp.item.find(i => i.name === 'Items');
if (itemsFolder) {
  const getItems = itemsFolder.item.find(i => i.name.toLowerCase().includes('get items'));
  if (getItems && getItems.request && getItems.request.url.query) {
    if (!getItems.request.url.query.find(q => q.key === 'export')) {
      getItems.request.url.query.push({ key: 'export', value: 'csv', description: 'Set to "csv" to download list as a CSV file' });
      getItems.request.url.query.push({ key: 'subcategoryId', value: '', description: 'Filter items by subcategory UUID' });
    }
  }
}

// Add Subcategories folder
const hasSubcategories = adminApp.item.find(i => i.name === 'Subcategories');
if (!hasSubcategories) {
  const categoriesFolder = adminApp.item.find(i => i.name === 'Categories');
  
  const subcategoriesFolder = {
    name: 'Subcategories',
    item: [
      {
        name: 'Get Subcategories',
        request: {
          method: 'GET',
          header: [{ key: 'Authorization', value: 'Bearer {{adminToken}}', type: 'text' }],
          url: {
            raw: '{{baseUrl}}/api/v1/subcategories',
            host: ['{{baseUrl}}'],
            path: ['api', 'v1', 'subcategories'],
            query: [{ key: 'categoryId', value: '', description: 'Filter by category UUID' }]
          }
        },
        response: []
      },
      {
        name: 'Create Subcategory',
        request: {
          method: 'POST',
          header: [{ key: 'Authorization', value: 'Bearer {{adminToken}}', type: 'text' }],
          body: {
            mode: 'raw',
            raw: JSON.stringify({ name: 'Berries', categoryId: 'UUID_HERE' }, null, 2),
            options: { raw: { language: 'json' } }
          },
          url: {
            raw: '{{baseUrl}}/api/v1/subcategories',
            host: ['{{baseUrl}}'],
            path: ['api', 'v1', 'subcategories']
          },
          description: '// name (Required): String (min 2, max 100)\n// categoryId (Required): UUID string'
        },
        response: []
      },
      {
        name: 'Update Subcategory',
        request: {
          method: 'PATCH',
          header: [{ key: 'Authorization', value: 'Bearer {{adminToken}}', type: 'text' }],
          body: {
            mode: 'raw',
            raw: JSON.stringify({ name: 'Fresh Berries' }, null, 2),
            options: { raw: { language: 'json' } }
          },
          url: {
            raw: '{{baseUrl}}/api/v1/subcategories/:id',
            host: ['{{baseUrl}}'],
            path: ['api', 'v1', 'subcategories', ':id'],
            variable: [{ key: 'id', value: 'UUID_HERE' }]
          },
          description: '// name (Optional): String (min 2, max 100)\n// categoryId (Optional): UUID string'
        },
        response: []
      },
      {
        name: 'Delete Subcategory',
        request: {
          method: 'DELETE',
          header: [{ key: 'Authorization', value: 'Bearer {{adminToken}}', type: 'text' }],
          url: {
            raw: '{{baseUrl}}/api/v1/subcategories/:id',
            host: ['{{baseUrl}}'],
            path: ['api', 'v1', 'subcategories', ':id'],
            variable: [{ key: 'id', value: 'UUID_HERE' }]
          }
        },
        response: []
      }
    ]
  };

  const catIndex = adminApp.item.findIndex(i => i.name === 'Categories');
  adminApp.item.splice(catIndex + 1, 0, subcategoriesFolder);
}

fs.writeFileSync(collectionPath, JSON.stringify(col, null, 2));
console.log('Postman collection updated with Subcategories and CSV export params');
