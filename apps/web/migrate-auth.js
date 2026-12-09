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

  if (content.includes('supabaseAuth')) {
    // Replace import
    content = content.replace(/import \{.*?supabaseAuth.*?\} from ['"]@\/lib\/supabase\/client['"];?/g, 'import { auth } from "@/lib/firebase";\nimport { updateEmail } from "firebase/auth";');
    
    // Replace getAccessToken()
    content = content.replace(/const token = supabaseAuth\.getAccessToken\(\)/g, 'const user = auth.currentUser;\n    if (!user) return;\n    const token = await user.getIdToken()');
    content = content.replace(/const token = await supabaseAuth\.getAccessToken\(\)/g, 'const user = auth.currentUser;\n    if (!user) return;\n    const token = await user.getIdToken()');
    
    // Replace refreshSession() - Firebase automatically refreshes
    content = content.replace(/const \{ success \} = await supabaseAuth\.refreshSession\(\)/g, 'const success = true; // Firebase auto-refreshes');
    
    // Replace signOut
    content = content.replace(/await supabaseAuth\.signOut\(\)/g, 'await auth.signOut()');
    
    // Replace updateUser({ email })
    content = content.replace(/await supabaseAuth\.updateUser\(\{ email: formEmail \}\)/g, 'await updateEmail(auth.currentUser, formEmail).then(() => ({ error: null })).catch(error => ({ error }))');

    // Replace getUser()
    content = content.replace(/supabaseAuth\.getUser\(\)\.then\(\(\{ user \}\) => \{/g, 'auth.onAuthStateChanged((user) => {');
  }

  if (content !== original) {
    fs.writeFileSync(filePath, content, 'utf8');
    console.log('Migrated Auth:', filePath);
  }
});
