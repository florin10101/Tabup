const fs = require('fs');
const path = require('path');

function walk(dir, callback) {
  fs.readdirSync(dir).forEach(f => {
    let dirPath = path.join(dir, f);
    let isDirectory = fs.statSync(dirPath).isDirectory();
    isDirectory ? walk(dirPath, callback) : callback(path.join(dir, f));
  });
}

walk('./src', (filePath) => {
  if (!filePath.endsWith('.tsx') && !filePath.endsWith('.ts')) return;

  let content = fs.readFileSync(filePath, 'utf8');
  let original = content;

  // Replace next/link
  if (content.includes('next/link')) {
    content = content.replace(/import Link from ['"]next\/link['"];?/g, 'import { Link } from "react-router-dom";');
    content = content.replace(/<Link\s+href=/g, '<Link to=');
  }

  // Replace next/navigation useRouter
  if (content.includes('next/navigation')) {
    content = content.replace(/import \{.*?useRouter.*?\} from ['"]next\/navigation['"];?/g, 'import { useNavigate } from "react-router-dom";');
    content = content.replace(/const router = useRouter\(\)/g, 'const navigate = useNavigate()');
    content = content.replace(/router\.push\(/g, 'navigate(');
    content = content.replace(/router\.replace\((.*?)\)/g, 'navigate($1, { replace: true })');
    content = content.replace(/router\.back\(\)/g, 'navigate(-1)');
    content = content.replace(/router\.refresh\(\)/g, 'window.location.reload()');
  }
  
  // Remove "use client" and "use server"
  content = content.replace(/^['"]use client['"];?\n?/gm, '');
  content = content.replace(/^['"]use server['"];?\n?/gm, '');

  if (content !== original) {
    fs.writeFileSync(filePath, content, 'utf8');
    console.log('Migrated:', filePath);
  }
});
